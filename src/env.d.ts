/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface Env {
  SQUARE_ENVIRONMENT: string;
  SQUARE_API_VERSION: string;
  SQUARE_APPLICATION_ID: string;
  SQUARE_APPLICATION_SECRET?: string;
  SQUARE_MERCHANT_ID: string;
  SQUARE_LOCATION_ID: string;
  SQUARE_TEAM_MEMBER_ID: string;
  SQUARE_ACCESS_TOKEN?: string;
  SQUARE_WEBHOOK_SIGNATURE_KEY?: string;
  SQUARE_WEBHOOK_URL?: string;
  PUBLIC_SITE_URL: string;
  BOOKING_TIMEZONE: string;
  SQUARE_BOOKING_OAUTH: KVNamespace;
  SQUARE_CATALOG: KVNamespace;
}

type Runtime = import("@astrojs/cloudflare").Runtime<Env>;

declare namespace App {
  interface Locals extends Runtime {}
}
