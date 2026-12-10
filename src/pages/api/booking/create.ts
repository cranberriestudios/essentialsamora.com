import type { APIRoute } from "astro";
import {
  createBookingRequestSchema,
  type ApiErrorCode,
  type BookingConfirmation,
  type CustomerInput,
} from "../../../lib/contracts/booking";
import { readEnv, ConfigurationError } from "../../../lib/server/env";
import {
  authorizePayment,
  cancelBooking,
  cancelPayment,
  completePayment,
  createBooking,
  createCustomer,
  findCustomerByEmail,
  getBusinessBookingStatus,
  getPayment,
  getServiceVariation,
  hasCustomerBookings,
  searchAvailability,
  SquareApiError,
} from "../../../lib/server/square";
import { serviceBySlug } from "../../../data/services";
import { getLiveCatalog, resolveLiveService } from "../../../lib/server/catalog";
import { getBookingAccessToken } from "../../../lib/server/square-oauth";
import {
  claimOperation,
  completeOperation,
  deletePendingOperation,
  enforceBookingRateLimit,
  getOperation,
  OperationClaimContentionError,
  OperationLeaseLostError,
  operationFingerprint,
  renewOperationLease,
  releaseOperationLease,
  saveOperationState,
} from "../../../lib/server/operations";
import {
  resolveVariationId,
  ServiceNotConfiguredError,
  type ServiceKey,
} from "../../../data/square-map";
import { isPreferredBookingStart } from "../../../lib/booking-slots";

export const prerender = false;

const FIRST_VISIT_DISCOUNT = 1500;

interface BookingPaymentState {
  variationId?: string;
  serviceName?: string;
  durationMinutes?: number;
  customerId?: string;
  firstVisitEligible?: boolean;
  paymentId?: string;
  bookingId?: string;
  bookingVersion?: number;
  paymentCompleted?: boolean;
  amount?: number;
  currency?: string;
  discountAmount?: number;
  variationVersion?: number;
  sourceTokenFingerprint?: string;
  compensating?: boolean;
  bookingCanceled?: boolean;
  paymentAttempt?: number;
}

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

  // A Square card nonce is transient. Excluding it lets a pending operation
  // reconcile with a newly tokenized card without changing the booking intent.
  const fingerprint = await operationFingerprint({ ...input, sourceToken: undefined });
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

  if (!existingOperation && !(await enforceBookingRateLimit(runtime.OPERATIONS_DB, {
    ip: request.headers.get("CF-Connecting-IP") ?? "unknown",
    email: input.customer.email,
  }))) {
    return jsonError("RATE_LIMITED", "Too many booking attempts were submitted. Please wait an hour or call the studio.", 429);
  }

  let variationId: string;
  let serviceName: string;
  const prior = existingOperation?.privateState as BookingPaymentState | undefined;
  try {
    if (replayingPendingOperation && prior?.variationId && prior.serviceName) {
      variationId = prior.variationId;
      serviceName = prior.serviceName;
    } else if (replayingPendingOperation && prior && Object.keys(prior).length) {
      // Pre-migration pending operations retain the original static identity.
      variationId = resolveVariationId(input.serviceKey as ServiceKey);
      serviceName = serviceBySlug(input.serviceKey.split(":")[0] ?? "")?.name ?? input.serviceKey;
    } else {
      const live = resolveLiveService(await getLiveCatalog(env), input.serviceKey);
      variationId = live.variationId;
      serviceName = live.service.name;
    }
  } catch (err) {
    if (err instanceof ServiceNotConfiguredError) {
      return jsonError("SERVICE_NOT_CONFIGURED", "This service is not yet bookable online.", 503);
    }
    if (err instanceof SquareApiError || err instanceof ConfigurationError) return jsonError("SQUARE_UNAVAILABLE", "Could not load the current services. Please try again.", 503);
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
      if (!isPreferredBookingStart(input.startAt, env.BOOKING_TIMEZONE)) {
        return jsonError("SLOT_UNAVAILABLE", "Please choose one of the displayed appointment times.", 409);
      }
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

  const state = (claim.operation.privateState ?? {}) as BookingPaymentState;
  let bookingId = state.bookingId;
  let paymentId = state.paymentId;
  let variation;
  let stage = "catalog lookup";
  let totalAmount: number;
  let discountAmount: number;
  try {
    // 2. Authoritative price/duration/version from Square Catalog.
    // Persist the selected Square identity before any customer, booking or payment mutation.
    if (state.variationId && state.variationId !== variationId) throw new OperationLeaseLostError();
    state.variationId = variationId;
    state.serviceName = serviceName;
    const selectedMinutes = Number(input.serviceKey.split(":")[1]);
    if (state.variationVersion && state.durationMinutes && state.amount !== undefined && state.currency) {
      variation = { variationVersion: state.variationVersion, amount: state.amount + (state.discountAmount ?? 0), currency: state.currency, durationMinutes: state.durationMinutes };
    } else {
      variation = await getServiceVariation(env, variationId);
      if (variation.durationMinutes !== selectedMinutes) throw new SquareApiError(409, ["CATALOG_CHANGED"], "service duration changed");
      state.durationMinutes = variation.durationMinutes;
    }
    await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);

    if (state.compensating && bookingId && state.bookingVersion) {
      stage = "booking compensation";
      await cancelBooking(env, bookingId, state.bookingVersion, bookingAccessToken, `${input.operationId}:cancel`);
      state.bookingCanceled = true;
      await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
      await deletePendingOperation(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
      return jsonError("BOOKING_FAILED", "The card was not charged, so the appointment was released. Please choose an available time and try again.", 409);
    }

    // 3. Customer: find by email or create (server-side; no enumeration surface).
    stage = "customer search";
    let customerId = state.customerId;
    if (!customerId) {
      customerId = await findCustomerByEmail(env, input.customer.email);
      if (state.firstVisitEligible === undefined) {
        state.firstVisitEligible = customerId
          ? !(await hasCustomerBookings(env, customerId, bookingAccessToken))
          : true;
        await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
      }
    }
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

    state.customerId = customerId;
    await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);

    if (state.amount === undefined || !state.currency || state.discountAmount === undefined || !state.variationVersion) {
      discountAmount = input.promoCode === "FIRST1" && state.firstVisitEligible
        ? Math.min(FIRST_VISIT_DISCOUNT, variation.amount)
        : 0;
      totalAmount = variation.amount - discountAmount;
      state.amount = totalAmount;
      state.currency = variation.currency;
      state.discountAmount = discountAmount;
      state.variationVersion = variation.variationVersion;
      await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
    } else {
      totalAmount = state.amount;
      discountAmount = state.discountAmount;
    }

    if (input.paymentMethod === "PAY_NOW" && (
      input.expectedTotal?.amount !== totalAmount || input.expectedTotal.currency !== state.currency
    )) {
      await deletePendingOperation(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
      const promoRejected = input.promoCode === "FIRST1" && discountAmount === 0;
      return jsonError(
        promoRejected ? "PROMO_NOT_ELIGIBLE" : "QUOTE_CHANGED",
        promoRejected
          ? "FIRST1 is for customers without a prior appointment. The current service price is shown before payment."
          : "The appointment total changed before payment. Review the updated total and try again.",
        409
      );
    }

    if (input.paymentMethod === "PAY_NOW" && !paymentId) {
      if (!input.sourceToken) {
        await deletePendingOperation(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
        return jsonError("VALIDATION", "Please enter your card details to pay now.", 400);
      }
      const sourceTokenFingerprint = await operationFingerprint(input.sourceToken);
      if (state.sourceTokenFingerprint && state.sourceTokenFingerprint !== sourceTokenFingerprint) {
        return jsonError("PAYMENT_STATUS_UNKNOWN", "A previous card authorization is still unresolved. Do not enter another card or start another booking; please contact the studio.", 503);
      }
      state.sourceTokenFingerprint = sourceTokenFingerprint;
      await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
      stage = "payment authorization";
      const payment = await authorizePayment({
        env,
        idempotencyKey: `${input.operationId}:pay:${state.paymentAttempt ?? 0}`,
        sourceToken: input.sourceToken,
        customerId,
        amount: totalAmount,
        currency: state.currency,
        note: `${serviceName} appointment${discountAmount ? " - FIRST1" : ""}`,
      });
      paymentId = payment.id;
      state.paymentId = paymentId;
      await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
      if (payment.status === "PENDING") {
        throw new SquareApiError(503, ["PAYMENT_STATUS_UNKNOWN"], "payment is pending");
      }
    } else if (input.paymentMethod === "PAY_NOW" && paymentId) {
      stage = "payment reconciliation";
      const paymentStatus = await getPayment(env, paymentId);
      if (paymentStatus === "PENDING") {
        throw new SquareApiError(503, ["PAYMENT_STATUS_UNKNOWN"], "payment is pending");
      }
      if (paymentStatus === "FAILED" || paymentStatus === "CANCELED") {
        if (bookingId && state.bookingVersion) {
          state.compensating = true;
          await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
          stage = "booking compensation";
          await cancelBooking(env, bookingId, state.bookingVersion, bookingAccessToken, `${input.operationId}:cancel`);
          state.bookingCanceled = true;
          await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
          await deletePendingOperation(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
          return jsonError("BOOKING_FAILED", "The card was not charged, so the appointment was released. Please choose an available time and try again.", 409);
        }
        throw new SquareApiError(402, ["PAYMENT_TERMINAL"], "payment authorization failed");
      }
      state.paymentCompleted = paymentStatus === "COMPLETED";
    }

    if (!bookingId) {
      stage = "booking creation";
      await renewOperationLease(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
      const booking = await createBooking({
        env,
        idempotencyKey: `${input.operationId}:booking`,
        customerId,
        startAt: input.startAt,
        serviceVariationId: variationId,
        serviceVariationVersion: state.variationVersion!,
        accessToken: bookingAccessToken,
        note: [input.note, discountAmount ? "Promo FIRST1 applied online." : ""].filter(Boolean).join("\n") || undefined,
      });
      bookingId = booking.booking?.id;
      const bookingVersion = booking.booking?.version;
      if (!bookingId || !bookingVersion) throw new SquareApiError(500, ["BOOKING"], "booking id or version missing");
      state.bookingId = bookingId;
      state.bookingVersion = bookingVersion;
      await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
    }

    if (input.paymentMethod === "PAY_NOW" && paymentId && !state.paymentCompleted) {
      stage = "payment completion";
      await completePayment(env, paymentId);
      state.paymentCompleted = true;
      await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
    }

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
        ["customer creation", "payment authorization", "payment reconciliation", "booking creation", "payment completion"].includes(stage) &&
        (err.status === 0 || err.status === 429 || err.status >= 500);
      if (stage === "payment completion" && bookingId && state.bookingVersion && paymentId && !outcomeUnknown) {
        try {
          const paymentStatus = await getPayment(env, paymentId);
          if (paymentStatus === "FAILED" || paymentStatus === "CANCELED") {
            state.compensating = true;
            await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
            stage = "booking compensation";
            await cancelBooking(env, bookingId, state.bookingVersion, bookingAccessToken, `${input.operationId}:cancel`);
            state.bookingCanceled = true;
            await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
            await deletePendingOperation(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
            return jsonError("BOOKING_FAILED", "The card was not charged, so the appointment was released. Please choose an available time and try again.", 409);
          }
        } catch {
          // A failed status check or compensation is itself uncertain. Keep the
          // durable operation so the same payment and booking can reconcile.
        }
        return jsonError("PAYMENT_STATUS_UNKNOWN", "Square is still confirming this appointment payment. Do not submit another booking or payment; please contact the studio if it does not resolve shortly.", 503);
      }
      if (outcomeUnknown || stage === "booking compensation") {
        return jsonError(
          stage.startsWith("payment") ? "PAYMENT_STATUS_UNKNOWN" : "BOOKING_STATUS_UNKNOWN",
          "Square is still confirming this appointment or payment. Do not start another booking. Wait a moment, then retry once with the same details or check your email.",
          503
        );
      }

      if (stage === "payment authorization" && err.status > 0 && err.status < 500) {
        delete state.sourceTokenFingerprint;
        state.paymentAttempt = (state.paymentAttempt ?? 0) + 1;
        if (state.paymentAttempt >= 3) {
          await deletePendingOperation(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
          return jsonError("PAYMENT_DECLINED", "Your card was not charged. Please wait before trying another card or contact the studio.", 402);
        }
        await saveOperationState(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken, state);
        await releaseOperationLease(runtime.OPERATIONS_DB, "booking", input.operationId, fingerprint, ownerToken);
        return jsonError("PAYMENT_FAILED", "Your card was not charged. Check your card details and try again, or contact the studio.", 402);
      }

      if (stage === "booking creation" && paymentId) {
        try {
          await cancelPayment(env, paymentId);
        } catch {
          return jsonError("PAYMENT_STATUS_UNKNOWN", "The card authorization could not be reconciled. Do not retry or submit another payment; please contact the studio.", 503);
        }
      }
      if (stage === "payment reconciliation" && bookingId) {
        return jsonError("PAYMENT_STATUS_UNKNOWN", "The appointment exists, but payment needs review. Do not submit another booking or payment; please contact the studio.", 503);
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
      if (stage.startsWith("payment")) {
        return jsonError(
          err.codes.includes("PAYMENT_TERMINAL") ? "PAYMENT_DECLINED" : "PAYMENT_FAILED",
          "Your card was not charged. Check your card details and try again, or contact the studio.",
          402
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
    serviceName: serviceName,
    startAt: booked,
    displayTime: fmt.format(new Date(booked)),
    timezone: env.BOOKING_TIMEZONE,
    durationMinutes: variation!.durationMinutes,
    paymentMethod: input.paymentMethod,
    total: { amount: totalAmount, currency: state.currency! },
    ...(input.paymentMethod === "PAY_NOW"
      ? { amountPaid: { amount: totalAmount, currency: state.currency! }, paymentId }
      : { amountDueAtVisit: { amount: totalAmount, currency: state.currency! } }),
    ...(discountAmount ? { discount: { amount: discountAmount, code: "FIRST1" } } : {}),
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
