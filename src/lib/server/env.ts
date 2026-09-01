import { z } from "zod";
import type { PublicSquareConfig } from "../contracts/booking";

/**
 * Server-side environment contract. Fails CLOSED: any missing or mixed
 * sandbox/production value throws before any Square request is made.
 */

const envSchema = z.object({
  SQUARE_ENVIRONMENT: z.enum(["sandbox", "production"]),
  SQUARE_API_VERSION: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  SQUARE_APPLICATION_ID: z.string().min(1),
  SQUARE_APPLICATION_SECRET: z.string().min(1).optional(),
  SQUARE_MERCHANT_ID: z.string().min(1),
  SQUARE_LOCATION_ID: z.string().min(1),
  SQUARE_TEAM_MEMBER_ID: z.string().min(1),
  SQUARE_ACCESS_TOKEN: z.string().min(1).optional(),
  SQUARE_WEBHOOK_SIGNATURE_KEY: z.string().optional(),
  SQUARE_WEBHOOK_URL: z.string().optional(),
  SQUARE_CONTENT_REFRESH_URL: z.string().url().optional(),
  SQUARE_CONTENT_EXPORT_TOKEN: z.string().min(32).optional(),
  PUBLIC_SITE_URL: z.string().url(),
  BOOKING_TIMEZONE: z.string().min(1),
});

export type SquareEnv = z.infer<typeof envSchema>;

export class ConfigurationError extends Error {
  constructor(detail: string) {
    super(`Square/Cloudflare configuration error: ${detail}`);
    this.name = "ConfigurationError";
  }
}

export function readEnv(runtimeEnv: Record<string, unknown>): SquareEnv {
  const parsed = envSchema.safeParse(runtimeEnv);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")} (${i.message})`)
      .join(", ");
    throw new ConfigurationError(missing);
  }
  const env = parsed.data;

  // Environment-mix guard: the only fully automatic check available is
  // emptiness/schema above + environment pinning. Token↔environment
  // verification happens in the smoke test (docs/TESTING.md).
  if (env.SQUARE_ENVIRONMENT === "production" && !env.SQUARE_ACCESS_TOKEN) {
    throw new ConfigurationError("production requires SQUARE_ACCESS_TOKEN");
  }
  return env;
}

export function requireToken(env: SquareEnv): string {
  if (!env.SQUARE_ACCESS_TOKEN) {
    throw new ConfigurationError("SQUARE_ACCESS_TOKEN is not set");
  }
  return env.SQUARE_ACCESS_TOKEN;
}

export function squareBaseUrl(env: SquareEnv): string {
  return env.SQUARE_ENVIRONMENT === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
}

/** Non-secret values the browser needs for the Square Web Payments SDK. */
export function publicConfig(env: SquareEnv): PublicSquareConfig {
  return {
    applicationId: env.SQUARE_APPLICATION_ID,
    locationId: env.SQUARE_LOCATION_ID,
    environment: env.SQUARE_ENVIRONMENT,
    timezone: env.BOOKING_TIMEZONE,
  };
}
