import type { APIRoute } from "astro";
import { readEnv } from "../../../../lib/server/env";
import {
  authorizationUrl,
  createOAuthState,
  hasBookingAuthorization,
} from "../../../../lib/server/square-oauth";

export const prerender = false;

export const GET: APIRoute = async () => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;
  const env = readEnv(runtime as unknown as Record<string, unknown>);
  if (await hasBookingAuthorization(env, runtime.SQUARE_BOOKING_OAUTH)) {
    return new Response("Not found", { status: 404 });
  }
  const state = await createOAuthState(runtime.SQUARE_BOOKING_OAUTH);
  return Response.redirect(authorizationUrl(env, state), 302);
};
