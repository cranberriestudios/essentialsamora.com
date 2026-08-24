import type { APIRoute } from "astro";
import {
  createBookingRequestSchema,
  type ApiErrorCode,
  type BookingConfirmation,
} from "../../../lib/contracts/booking";
import { readEnv, ConfigurationError } from "../../../lib/server/env";
import {
  authorizePayment,
  cancelPayment,
  completePayment,
  createBooking,
  createCustomer,
  findCustomerByEmail,
  getServiceVariation,
  searchAvailability,
  SquareApiError,
} from "../../../lib/server/square";
import { serviceBySlug } from "../../../data/services";
import {
  resolveVariationId,
  ServiceNotConfiguredError,
  type ServiceKey,
} from "../../../data/square-map";

export const prerender = false;

function jsonError(code: ApiErrorCode, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * POST /api/booking/create — transactional booking + payment.
 *
 * Order of operations (see docs/ARCHITECTURE.md):
 *   validate → resolve Square ids → re-verify slot → customer →
 *   AUTHORIZE payment (autocomplete:false) → create booking →
 *   CAPTURE payment (or VOID the authorization if booking fails).
 *
 * Amounts always come from Square Catalog, never from the browser.
 */
export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  let env;
  try {
    env = readEnv(workerEnv as unknown as Record<string, unknown>);
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return jsonError("CONFIGURATION", "Online booking is temporarily unavailable.", 503);
    }
    throw err;
  }

  let input;
  try {
    input = createBookingRequestSchema.parse(await request.json());
  } catch {
    return jsonError("VALIDATION", "Please check your booking details and try again.", 400);
  }

  const slug = input.serviceKey.split(":")[0] ?? "";
  const service = serviceBySlug(slug);
  if (!service) return jsonError("VALIDATION", "Unknown service.", 400);

  let variationId: string;
  try {
    variationId = resolveVariationId(input.serviceKey as ServiceKey);
  } catch (err) {
    if (err instanceof ServiceNotConfiguredError) {
      return jsonError("SERVICE_NOT_CONFIGURED", "This service is not yet bookable online.", 503);
    }
    throw err;
  }

  // 1. Re-verify the slot: displayed availability is not a reservation.
  let slotStillOpen = false;
  try {
    const start = new Date(input.startAt);
    const window = await searchAvailability({
      env,
      serviceVariationId: variationId,
      startAtRange: {
        startAt: start.toISOString(),
        endAt: new Date(start.getTime() + 15 * 60_000).toISOString(),
      },
    });
    slotStillOpen = (window.availabilities ?? []).some(
      (a) => a.startAt && new Date(a.startAt).getTime() === start.getTime()
    );
  } catch (err) {
    if (err instanceof SquareApiError) {
      return jsonError("SQUARE_UNAVAILABLE", "Could not verify your time. Please try again.", 502);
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

  let paymentId: string | undefined;
  let bookingId: string | undefined;
  try {
    // 2. Authoritative price/duration/version from Square Catalog.
    const variation = await getServiceVariation(env, variationId);

    // 3. Customer: find by email or create (server-side; no enumeration surface).
    let customerId = await findCustomerByEmail(env, input.customer.email);
    if (!customerId) {
      customerId = await createCustomer(env, {
        ...input.customer,
        idempotencyKey: crypto.randomUUID(),
      });
    }

    // 4. Authorize payment with the trusted catalog amount.
    paymentId = await authorizePayment({
      env,
      idempotencyKey: crypto.randomUUID(),
      sourceToken: input.sourceToken,
      customerId,
      amount: variation.amount,
      currency: variation.currency,
      note: `${service.name} — ${input.startAt} (Essentials Amora online booking)`,
    });

    // 5. Create the booking.
    const booking = await createBooking({
      env,
      idempotencyKey: crypto.randomUUID(),
      customerId,
      startAt: input.startAt,
      durationMinutes: variation.durationMinutes,
      serviceVariationId: variationId,
      serviceVariationVersion: variation.variationVersion,
      note: input.note,
    });
    bookingId = booking.booking?.id;
    if (!bookingId) throw new SquareApiError(500, ["BOOKING"], "booking id missing");

    // 6. Booking succeeded → capture the authorization.
    await completePayment(env, paymentId);
  } catch (err) {
    if (!bookingId && paymentId) {
      // Booking failed after authorization → void the hold, customer not charged.
      try {
        await cancelPayment(env, paymentId);
      } catch (voidErr) {
        console.error("CRITICAL: payment void failed after booking failure", {
          status: voidErr instanceof SquareApiError ? voidErr.status : "network",
        });
      }
      return jsonError(
        "BOOKING_FAILED",
        "We couldn't complete your booking. Your card was not charged.",
        502
      );
    }
    if (err instanceof SquareApiError) {
      if (err.status === 400 || err.status === 402) {
        return jsonError("PAYMENT_DECLINED", "Your payment was declined. Please try another card.", 402);
      }
      return jsonError("SQUARE_UNAVAILABLE", "Our booking system had a problem. Please try again.", 502);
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
  const variation = await getServiceVariation(env, variationId);
  const confirmation: BookingConfirmation = {
    bookingId: bookingId!,
    serviceName: service.name,
    startAt: booked,
    displayTime: fmt.format(new Date(booked)),
    timezone: env.BOOKING_TIMEZONE,
    durationMinutes: variation.durationMinutes,
    amountPaid: { amount: variation.amount, currency: variation.currency },
  };
  return Response.json(confirmation, { status: 201 });
};
