# essentialsamora.com

Custom-owned website for **Essentials Amora** (Soluna Touch Therapy), a massage
therapy studio in Gainesville, FL — migrated off Wix onto Cloudflare with
**Square as the headless transactional backend** (appointments, catalog,
customers, orders, and payments). Square is infrastructure, not the frontend:
booking and product-checkout UI are native to this site.

## Stack

| Layer          | Technology                                                        |
| -------------- | ----------------------------------------------------------------- |
| Framework      | Astro 7 (static-first; `/api/*` routes render on-demand)          |
| Interactive UI | Vue 3 islands (`src/components/booking/`) + Reka UI primitives    |
| Language       | TypeScript (strict, `noUncheckedIndexedAccess`)                   |
| CSS            | Tailwind CSS 4 + `@theme` design tokens (`src/styles/global.css`) |
| Validation     | Zod (browser ↔ Worker contracts in `src/lib/contracts/`)          |
| Appointments   | Square Bookings OAuth; optional online payment or pay at visit     |
| Payments       | Square Web Payments SDK loaded only when online payment is chosen  |
| Backend APIs   | Square Bookings / Customers / Catalog / Payments                  |
| Hosting        | Cloudflare Workers (static assets + Worker SSR for API routes)    |
| Tests          | Vitest (unit) · Playwright (e2e)                                  |

## Commands

```sh
npm install
npm run dev        # local dev (workerd runtime via @cloudflare/vite-plugin)
npm run build      # build to dist/
npm run preview    # astro preview against workerd
npm run deploy     # build + wrangler deploy
npm test           # vitest unit tests
npm run test:e2e   # playwright (BASE_URL env to target)
npm run check      # astro check + tsc
```

Use an account-authorized Wrangler session to apply D1 migrations before
deploying code that depends on them:

```sh
npx wrangler d1 migrations apply essentialsamora-operations --remote
```

## Environments & secrets

`wrangler.jsonc` holds **non-secret** public config. Secrets go through
`wrangler secret put SQUARE_ACCESS_TOKEN` (and the same for the webhook key and
OAuth application secret). Booking OAuth tokens live in the bound Cloudflare
KV namespace. All names are in `.env.example`. Server code fails *closed*: any
missing Square value makes transactional endpoints return a customer-safe 503;
the marketing site stays fully functional.

## Live

- Preview (current): https://essentialsamora.royal-mode-6adb.workers.dev
- Production (pending DNS transfer): https://www.essentialsamora.com

## Architecture & migration

See `docs/ARCHITECTURE.md`, `docs/SQUARE-ACCESS.md`, `docs/MIGRATION.md`,
`docs/TESTING.md`.

## Repository flow

GitLab is the development source of truth. Push `main` and release tags to
GitLab; its CI runs type, lint, unit, and production-build checks before
mirroring canonical refs to the private GitHub repository. Do not push ordinary
development changes directly to GitHub. See `AGENTS.md` for the repository
rules and `docs/MIGRATION.md` for the remaining DNS cutover work.
