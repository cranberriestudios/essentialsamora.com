import { handle } from "@astrojs/cloudflare/handler";
import { readEnv } from "./lib/server/env";
import { SquareApiError } from "./lib/server/square";
import { refreshCatalog } from "./lib/server/catalog";
import { maintainBookingAuthorization } from "./lib/server/square-oauth";

export default {
  fetch(request, env, ctx) {
    return handle(request, env, ctx);
  },
  async scheduled(_controller, runtime) {
    try {
      const env = readEnv(runtime as unknown as Record<string, unknown>);
      if (env.SQUARE_ENVIRONMENT !== "production") return;
      // Keep the storefront catalog warm so page loads never wait on Square.
      try {
        await refreshCatalog(env, runtime.SQUARE_CATALOG);
      } catch (error) {
        console.error("Scheduled Square catalog refresh failed", {
          kind: error instanceof Error ? error.name : "Unknown",
          ...(error instanceof SquareApiError ? { status: error.status, codes: error.codes } : {}),
        });
      }
      await maintainBookingAuthorization(env, runtime.SQUARE_BOOKING_OAUTH);
    } catch (error) {
      console.error("Scheduled Square booking authorization failed", {
        kind: error instanceof Error ? error.name : "Unknown",
        ...(error instanceof SquareApiError ? { status: error.status, codes: error.codes } : {}),
      });
      // Do not forward raw upstream errors or token material to runtime logs.
      // eslint-disable-next-line preserve-caught-error -- upstream causes can contain confidential Square details.
      throw new Error("Scheduled Square booking authorization failed");
    }
  },
} satisfies ExportedHandler<Env>;
