import type { APIRoute } from "astro";
import { readEnv, ConfigurationError } from "../../../lib/server/env";
import { getBusinessBookingStatus, SquareApiError } from "../../../lib/server/square";
import { hasBookingAuthorization } from "../../../lib/server/square-oauth";

export const prerender = false;

export const GET: APIRoute = async () => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;
  try {
    const env = readEnv(runtime as unknown as Record<string, unknown>);
    const status = await getBusinessBookingStatus(env);
    const authorized = await hasBookingAuthorization(env, runtime.SQUARE_BOOKING_OAUTH);
    return Response.json({ enabled: status.bookingEnabled && authorized });
  } catch (error) {
    if (error instanceof ConfigurationError || error instanceof SquareApiError) {
      return Response.json({ enabled: false }, { status: 503 });
    }
    throw error;
  }
};
