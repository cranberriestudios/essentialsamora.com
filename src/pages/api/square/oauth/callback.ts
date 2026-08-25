import type { APIRoute } from "astro";
import { readEnv } from "../../../../lib/server/env";
import {
  consumeOAuthState,
  exchangeAuthorizationCode,
} from "../../../../lib/server/square-oauth";

export const prerender = false;

function message(text: string, status: number): Response {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Square authorization</title><body><h1>${text}</h1><p>You can close this window.</p></body></html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "Cache-Control": "no-store",
    },
  });
}

export const GET: APIRoute = async ({ url }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code");

  if (!(await consumeOAuthState(runtime.SQUARE_BOOKING_OAUTH, state))) {
    return message("Authorization could not be verified", 400);
  }
  if (!code || url.searchParams.get("response_type") !== "code") {
    return message("Square authorization was not completed", 400);
  }

  try {
    const env = readEnv(runtime as unknown as Record<string, unknown>);
    await exchangeAuthorizationCode(env, runtime.SQUARE_BOOKING_OAUTH, code);
    return message("Square calendar authorization is complete", 200);
  } catch (error) {
    console.error("Square OAuth callback failed", error);
    return message("Square authorization failed", 502);
  }
};
