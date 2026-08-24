# Agent Notes — essentialsamora.com

## Repository Source of Truth

GitLab is canonical.

GitHub is a forced downstream publication mirror produced by GitLab CI using:

```bash
git push github --mirror --force
```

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
