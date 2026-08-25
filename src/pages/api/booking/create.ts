import type { APIRoute } from "astro";
import {
  createBookingRequestSchema,
  type ApiErrorCode,
  type BookingConfirmation,
  type CustomerInput,
} from "../../../lib/contracts/booking";
import { readEnv, ConfigurationError } from "../../../lib/server/env";
import {
  createBooking,
  createCustomer,
  findCustomerByEmail,
  getBusinessBookingStatus,
  getServiceVariation,
  searchAvailability,
  SquareApiError,
} from "../../../lib/server/square";
import { serviceBySlug } from "../../../data/services";
import { getBookingAccessToken } from "../../../lib/server/square-oauth";
import {
  claimOperation,
  completeOperation,
  deletePendingOperation,
  getOperation,
  OperationClaimContentionError,
  OperationLeaseLostError,
  operationFingerprint,
  renewOperationLease,
} from "../../../lib/server/operations";
import {
  resolveVariationId,
  ServiceNotConfiguredError,
  type ServiceKey,
} from "../../../data/square-map";

export const prerender = false;

function jsonError(
  code: ApiErrorCode,
  message: string,
  status: number,
  field?: keyof CustomerInput
) {
  return Response.json({ error: { code, message, ...(field ? { field } : {}) } }, { status });
}

/**
 * POST /api/booking/create — Square-backed appointment booking.
 *
 * Order of operations (see docs/ARCHITECTURE.md):
 *   validate → resolve Square ids → re-verify slot → customer → booking.
 *
 * Amounts always come from Square Catalog, never from the browser.
 */
export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;
  let env;
  try {
    env = readEnv(runtime as unknown as Record<string, unknown>);
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return jsonError("CONFIGURATION", "Online booking is temporarily unavailable.", 503);
    }
    throw err;
  }

  let input;
  try {
    const parsed = createBookingRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = issue?.path[0] === "customer" ? issue.path[1] : undefined;
      return jsonError(
        "VALIDATION",
        issue?.message ?? "Please check your booking details and try again.",
        400,
        typeof field === "string" ? (field as keyof CustomerInput) : undefined
      );
    }
    input = parsed.data;
  } catch {
    return jsonError("VALIDATION", "Please check your booking details and try again.", 400);
  }

  const slug = input.serviceKey.split(":")[0] ?? "";
  const service = serviceBySlug(slug);
  if (!service) return jsonError("VALIDATION", "Unknown service.", 400);

  const fingerprint = await operationFingerprint(input);
  const existingOperation = await getOperation<BookingConfirmation>(
    runtime.OPERATIONS_DB,
    "booking",
    input.operationId
  );
  if (existingOperation && existingOperation.fingerprint !== fingerprint) {
    return jsonError(
      "BOOKING_STATUS_UNKNOWN",
      "These details differ from an earlier booking attempt. Please check your email or call the studio before trying again.",
      409
    );
  }
  if (existingOperation?.status === "completed" && existingOperation.result) {
    return Response.json(existingOperation.result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const replayingPendingOperation = existingOperation?.status === "pending";

  let variationId: string;
  try {
    variationId = resolveVariationId(input.serviceKey as ServiceKey);
  } catch (err) {
    if (err instanceof ServiceNotConfiguredError) {
      return jsonError("SERVICE_NOT_CONFIGURED", "This service is not yet bookable online.", 503);
    }
    throw err;
  }

  let bookingAccessToken: string;
  try {
    const bookingStatus = await getBusinessBookingStatus(env);
    if (!bookingStatus.bookingEnabled) {
      return jsonError("CONFIGURATION", "Online booking is temporarily unavailable.", 503);
    }
    bookingAccessToken = await getBookingAccessToken(env, runtime.SQUARE_BOOKING_OAUTH);
  } catch (err) {
    if (err instanceof ConfigurationError || err instanceof SquareApiError) {
      return jsonError("SQUARE_UNAVAILABLE", "Online booking is temporarily unavailable.", 503);
    }
    throw err;
  }

  if (!replayingPendingOperation) {
    // Displayed availability is not a reservation. Pending retries skip this
    // check so Square can replay the original idempotent booking request.
    let slotStillOpen: boolean;
    try {
      const start = new Date(input.startAt);
      const halfDayMs = 12 * 60 * 60_000;
      const window = await searchAvailability({
        env,
        serviceVariationId: variationId,
        startAtRange: {
          startAt: new Date(start.getTime() - halfDayMs).toISOString(),
          endAt: new Date(start.getTime() + halfDayMs).toISOString(),
        },
      });
      slotStillOpen = (window.availabilities ?? []).some(
        (a) => a.startAt && new Date(a.startAt).getTime() === start.getTime()
      );
    } catch (err) {
      if (err instanceof SquareApiError) {
        return jsonError(
          "SQUARE_UNAVAILABLE",
          "We couldn't recheck that time with Square. No appointment was created. Please wait a moment and try again.",
          502
        );
      }
      throw err;
    }
    if (!slotStillOpen) {
      return jsonError(
        "SLOT_UNAVAILABLE",
        "That time was just taken. Please choose another time.",
        409
      );
    }
  }

  let claim;
  try {
    claim = await claimOperation<BookingConfirmation>(
      runtime.OPERATIONS_DB,
      "booking",
      input.operationId,
      fingerprint
    );
  } catch (error) {
    if (error instanceof OperationClaimContentionError) {
      return jsonError(
        "BOOKING_STATUS_UNKNOWN",
        "This appointment is still being confirmed. Please wait a moment, then check your email or retry once with the same details.",
        503
      );
    }
    throw error;
  }
  if (claim.operation.fingerprint !== fingerprint) {
    return jsonError(
      "BOOKING_STATUS_UNKNOWN",
      "These details differ from an earlier booking attempt. Please check your email or call the studio before trying again.",
      409
    );
  }
  if (claim.operation.status === "completed" && claim.operation.result) {
    return Response.json(claim.operation.result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }
  if (!claim.acquired || !claim.ownerToken) {
    return jsonError(
      "BOOKING_STATUS_UNKNOWN",
      "This appointment is still being confirmed. Please wait a moment, then check your email or retry once with the same details.",
      503
    );
  }
  const ownerToken = claim.ownerToken;

  let bookingId: string | undefined;
  let variation;
  let stage = "catalog lookup";
  try {
    // 2. Authoritative price/duration/version from Square Catalog.
    variation = await getServiceVariation(env, variationId);

    // 3. Customer: find by email or create (server-side; no enumeration surface).
    stage = "customer search";
    let customerId = await findCustomerByEmail(env, input.customer.email);
    if (!customerId) {
      stage = "customer creation";
      await renewOperationLease(
        runtime.OPERATIONS_DB,
        "booking",
        input.operationId,
        fingerprint,
        ownerToken
      );
      customerId = await createCustomer(env, {
        ...input.customer,
        idempotencyKey: `${input.operationId}:customer`,
      });
    }

    // 4. Create the booking. Payment is collected in person.
    stage = "booking creation";
    await renewOperationLease(
      runtime.OPERATIONS_DB,
      "booking",
      input.operationId,
      fingerprint,
      ownerToken
    );
    const booking = await createBooking({
      env,
      idempotencyKey: `${input.operationId}:booking`,
      customerId,
      startAt: input.startAt,
      serviceVariationId: variationId,
      serviceVariationVersion: variation.variationVersion,
      accessToken: bookingAccessToken,
      note: input.note,
    });
    bookingId = booking.booking?.id;
    if (!bookingId) throw new SquareApiError(500, ["BOOKING"], "booking id missing");

  } catch (err) {
    if (err instanceof OperationLeaseLostError) {
      return jsonError(
        "BOOKING_STATUS_UNKNOWN",
        "This appointment is still being confirmed. Please wait a moment, then check your email or retry once with the same details.",
        503
      );
    }
    if (err instanceof SquareApiError) {
      console.error("Square booking pipeline failed", {
        stage,
        status: err.status,
        codes: err.codes,
        fields: err.fields,
        serviceKey: input.serviceKey,
      });
      const outcomeUnknown =
        (stage === "customer creation" || stage === "booking creation") &&
        (err.status === 0 || err.status === 429 || err.status >= 500);
      if (outcomeUnknown) {
        return jsonError(
          "BOOKING_STATUS_UNKNOWN",
          "Square did not confirm the booking result. Please wait a moment and retry once with the same details, or check your email before calling the studio.",
          503
        );
      }
      await deletePendingOperation(
        runtime.OPERATIONS_DB,
        "booking",
        input.operationId,
        fingerprint,
        ownerToken
      );
      if (err.codes.includes("INVALID_PHONE_NUMBER") || err.fields.includes("phone")) {
        return jsonError("VALIDATION", "Please enter a valid phone number.", 400, "phone");
      }
      if (err.fields.includes("email")) {
        return jsonError(
          "VALIDATION",
          "Please enter a valid email address that can receive appointment confirmations.",
          400,
          "email"
        );
      }
      if (stage === "catalog lookup") {
        return jsonError(
          "SQUARE_UNAVAILABLE",
          "We couldn't confirm this service's current details. No appointment was created. Please choose the service again or call the studio.",
          502
        );
      }
      if (stage === "customer search" || stage === "customer creation") {
        return jsonError(
          "SQUARE_UNAVAILABLE",
          "We couldn't save your contact details with Square. No appointment was created. Please wait a moment and try again.",
          502
        );
      }
      if (err.status === 401 || err.status === 403) {
        return jsonError(
          "CONFIGURATION",
          "Online booking is temporarily unavailable. No appointment was created. Please call the studio to book.",
          503
        );
      }
      if (err.status === 429) {
        return jsonError(
          "SQUARE_UNAVAILABLE",
          "Square is receiving too many booking requests right now. No appointment was created. Please wait a minute and try again.",
          503
        );
      }
      return jsonError(
        "BOOKING_FAILED",
        "Square couldn't create the appointment. No appointment was created. Please wait a moment and try again, or call the studio.",
        502
      );
    }
    throw err;
  }

  const booked = await Promise.resolve(input.startAt); // startAt already Square-verified
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: env.BOOKING_TIMEZONE,
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const confirmation: BookingConfirmation = {
    bookingId: bookingId!,
    serviceName: service.name,
    startAt: booked,
    displayTime: fmt.format(new Date(booked)),
    timezone: env.BOOKING_TIMEZONE,
    durationMinutes: variation!.durationMinutes,
    amountDueAtVisit: { amount: variation!.amount, currency: variation!.currency },
  };
  try {
    await completeOperation(
      runtime.OPERATIONS_DB,
      "booking",
      input.operationId,
      fingerprint,
      ownerToken,
      confirmation
    );
  } catch (error) {
    console.error("Booking confirmation persistence failed", {
      operationId: input.operationId,
      error: error instanceof Error ? error.name : "unknown",
    });
    return jsonError(
      "BOOKING_STATUS_UNKNOWN",
      "Your appointment may have been created, but confirmation was interrupted. Please check your email or call the studio before trying again.",
      503
    );
  }
  return Response.json(confirmation, {
    status: 201,
    headers: { "Cache-Control": "no-store" },
  });
};
