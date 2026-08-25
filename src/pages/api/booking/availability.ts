import type { APIRoute } from "astro";
import { availabilityRequestSchema, type AvailabilityResponse } from "../../../lib/contracts/booking";
import { ConfigurationError, readEnv } from "../../../lib/server/env";
import { getBusinessBookingStatus, searchAvailability, SquareApiError } from "../../../lib/server/square";
import { hasBookingAuthorization } from "../../../lib/server/square-oauth";
import {
  resolveVariationId,
  ServiceNotConfiguredError,
  type ServiceKey,
} from "../../../data/square-map";

export const prerender = false;

function jsonError(code: string, message: string, status: number) {
  return Response.json({ error: { code, message } }, { status });
}

/**
 * POST /api/booking/availability
 * Body: { serviceKey: "slug:minutes", date: "YYYY-MM-DD" }
 * Square remains authoritative for availability; we never fabricate slots.
 */
export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;

  let env;
  try {
    env = readEnv(runtime as unknown as Record<string, unknown>);
  } catch {
    return jsonError("CONFIGURATION", "Online booking is temporarily unavailable.", 503);
  }

  let input;
  try {
    input = availabilityRequestSchema.parse(await request.json());
  } catch {
    return jsonError("VALIDATION", "Invalid availability request.", 400);
  }

  let variationId: string;
  try {
    variationId = resolveVariationId(input.serviceKey as ServiceKey);
  } catch (err) {
    if (err instanceof ServiceNotConfiguredError) {
      return jsonError("SERVICE_NOT_CONFIGURED", "This service is not yet bookable online.", 503);
    }
    throw err;
  }

  // Enforce the business rule from the Wix policy: bookable up to 1 month out.
  const dayStart = new Date(`${input.date}T00:00:00`);
  if (Number.isNaN(dayStart.getTime())) return jsonError("VALIDATION", "Invalid date.", 400);
  const now = new Date();
  const max = new Date(now);
  max.setDate(max.getDate() + 31);
  if (dayStart < new Date(now.toDateString()) || dayStart > max) {
    return jsonError("VALIDATION", "Date is outside the bookable window.", 400);
  }

  const nextDay = new Date(dayStart);
  nextDay.setDate(nextDay.getDate() + 1);

  try {
    const bookingStatus = await getBusinessBookingStatus(env);
    if (!bookingStatus.bookingEnabled) {
      return jsonError("BOOKING_NOT_ENABLED", "Online booking is temporarily unavailable.", 503);
    }
    if (!(await hasBookingAuthorization(env, runtime.SQUARE_BOOKING_OAUTH))) {
      return jsonError("BOOKING_NOT_ENABLED", "Online booking is temporarily unavailable.", 503);
    }
    const result = await searchAvailability({
      env,
      serviceVariationId: variationId,
      startAtRange: {
        startAt: dayStart.toISOString(),
        endAt: nextDay.toISOString(),
      },
    });

    const durationMinutes = Number(input.serviceKey.split(":")[1]);
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: env.BOOKING_TIMEZONE,
      hour: "numeric",
      minute: "2-digit",
      weekday: "short",
      month: "short",
      day: "numeric",
    });

    const response: AvailabilityResponse = {
      date: input.date,
      timezone: env.BOOKING_TIMEZONE,
      durationMinutes,
      slots: (result.availabilities ?? [])
        .filter((a) => typeof a.startAt === "string")
        .map((a) => ({
          startAt: a.startAt as string,
          label: formatter.format(new Date(a.startAt as string)),
        })),
    };
    return Response.json(response);
  } catch (err) {
    if (err instanceof ConfigurationError) {
      return jsonError("BOOKING_NOT_ENABLED", "Online booking is temporarily unavailable.", 503);
    }
    if (err instanceof SquareApiError) {
      return jsonError("SQUARE_UNAVAILABLE", "Could not check availability. Please try again.", 502);
    }
    throw err;
  }
};
