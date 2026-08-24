# Agent Notes — essentialsamora.com

## Build / verify

- `npm run build` then `npm run preview` (workerd). `npm test`, `npm run check`.
- Deploy: `npm run deploy` (wrangler; auth via `CLOUDFLARE_API_KEY` + `CLOUDFLARE_EMAIL`).
- Never commit `.dev.vars` / `.env*`. Square secrets only via `wrangler secret put`.

## Architecture rules (contract with the brief)

- Square is infra, not UI. Booking/payment never bounce to a Square-hosted URL.
- `/api/booking/create` orchestration order is load-bearing: authorize → book →
  capture; void the authorization if booking fails. Do not reorder.
- Payment amounts come from Square Catalog server-side. The browser never
  supplies prices, durations, location IDs, or catalog versions.
- Availability only comes from Square `availability/search`; never fabricate slots
  or keep a parallel calendar.
- Missing Square config must fail closed with a friendly 503, never an exception.
- `src/data/square-map.ts` variation IDs are empty until the Square inventory
  step; `resolveVariationId` must keep throwing until filled.
- CBD transactions stay disabled until Square CBD program approval is confirmed
  (see docs/SQUARE-ACCESS.md). Do not work around with another processor.
- Square Web Payments SDK loads ONLY in the payment step of the booking flow.
- Keep marketing pages static (`export const prerender = true`); new SSR needs a
  reason.
- Re-run `npx wrangler types` if bindings change.

## Content conventions

- Business NAP single source: `src/data/business.ts`.
- Services: `src/data/services.ts`; products: `src/data/products.ts` (display
  copies — Square Catalog is authoritative for transactional price).
- Old Wix URLs redirect in `public/_redirects` (relative paths only). New old→new
  links go there; no blanket redirects to `/`.
