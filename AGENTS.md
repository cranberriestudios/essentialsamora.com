# Agent Notes — essentialsamora.com

## Repository Source of Truth

GitLab is canonical.

GitHub is a forced downstream publication mirror produced by GitLab CI. The
mirror publishes only canonical branches and tags, never GitLab-internal refs.

Never make authoritative code changes directly on GitHub.

All source changes must be committed and pushed to GitLab first. Allow GitLab
CI to mirror the resulting refs and tags to GitHub.

GitHub may be used for read-only inspection, distribution, and validation.

A GitHub-only commit, branch, or tag can be overwritten or removed by the next
GitLab mirror run. Never rely on GitHub to merge changes back into GitLab.

## Repository Operations

For cross-provider repository work, load the installed private
`project-management` skill first. Then load `gitlab` for canonical development,
CI/CD, and release operations, followed by `github` for downstream mirrors,
tags, releases, assets, and publishing verification. Load
`nextcloud-tasks-deck` only when Tasks or Deck are involved, and load
`cranberriestudios-dns` for DNS, tunnel, ingress, or certificate work.

Discover provider configuration and identity through the installed private
skills at runtime. Do not embed hosts, endpoints, IDs, accounts, credentials,
or other private operational details in this repository.

## Images

- Owner originals live in `media/originals/` (never served). Production
  derivatives are generated: `npm run images` → `public/assets/img/*-480w.webp`
  etc. Use `<ResponsiveImage>` with the extensionless stem.
- Never hotlink Wix (`static.wixstatic.com`). Do not migrate Wix stock imagery
  (e.g. "Citrus Fruits") without verified off-Wix reuse rights. Do not
  substitute stock/AI imagery where genuine business photography exists.

## Footer / legal

Every page must render the cranberrie signature (official icon at
`public/assets/brand/cranberrie-icon.png`, link to https://cranberriestudios.com)
plus a legal row: Terms · Privacy · Booking Policies · Shipping & Returns ·
Contact. The footer signature uses only the heavier-weight `cranberriestudios`
wordmark with the official icon and a dynamic Cranberrie copyright year; do not
add a customer copyright line or credit descriptor. Legal pages carry the
LegalAssumption drafting notice; `◆` marks decisions awaiting Erika's confirmation.

## Build / verify

- `npm run build` then `npm run preview` (workerd). `npm test`, `npm run check`.
- Deploy: `npm run deploy` (wrangler; auth via `CLOUDFLARE_API_KEY` + `CLOUDFLARE_EMAIL`).
- Never commit `.dev.vars` / `.env*`. Square secrets only via `wrangler secret put`.

## Architecture rules (contract with the brief)

- Square is infra, not UI. Booking/payment never bounce to a Square-hosted URL.
- `/api/booking/create` supports pay-at-visit and optional full prepayment. Its
  order is load-bearing: validate → authorize OAuth → recheck availability →
  resolve catalog/customer → authorize payment when selected → book → capture.
- Pending booking operations in D1 must bypass the stale-slot check and replay
  the same Square idempotency keys; never rotate an operation ID after an
  unknown outcome. Only the caller holding the operation lease may mutate
  Square, complete the record, or delete a definitive failure.
- New booking operations are rate-limited by hashed IP and email identities;
  retries of an existing idempotent operation must not consume another attempt.
- Payment amounts come from Square Catalog server-side. The browser never
  supplies prices, durations, location IDs, or catalog versions.
- Availability only comes from Square `availability/search`; never fabricate slots
  or keep a parallel calendar.
- Missing Square config must fail closed with a friendly 503, never an exception.
- `resolveVariationId` and `resolveProductVariationId` must fail closed for
  unknown or unconfigured mappings.
- CBD transactions are enabled only while the recorded Square CBD approval
  remains valid (see `docs/SQUARE-ACCESS.md`).
- Square Web Payments SDK loads only during product checkout or when the client
  explicitly chooses Pay Now for an appointment.
- Keep marketing pages static (`export const prerender = true`); new SSR needs a
  reason.
- Re-run `npx wrangler types` if bindings change.

## Content conventions

- Business NAP single source: `src/data/business.ts`.
- Services and products retain website-owned presentation defaults in
  `src/data/services.ts` and `src/data/products.ts`. Production builds run
  `npm run square:sync`; Square controls published membership, names,
  descriptions, images, prices, durations, and checkout mappings.
- Existing owner photography is the fallback when an established Square item
  has no image. A new Square item is not published until it has an image,
  description, location availability, and a supported fixed-price variation.
- Old Wix URLs redirect in `public/_redirects` (relative paths only). New old→new
  links go there; no blanket redirects to `/`.
