# essentialsamora.com

Custom-owned website for **Essentials Amora** (Soluna Touch Therapy), a massage
therapy studio in Gainesville, FL — migrated off Wix onto Cloudflare with
**Square as the headless transactional backend** (bookings, customers,
payments). Square is infrastructure, not the frontend: booking and payment UI
are native to this site.

## Stack

| Layer          | Technology                                                        |
| -------------- | ----------------------------------------------------------------- |
| Framework      | Astro 7 (static-first; `/api/*` routes render on-demand)          |
| Interactive UI | Vue 3 islands (`src/components/booking/`) + Reka UI primitives    |
| Language       | TypeScript (strict, `noUncheckedIndexedAccess`)                   |
| CSS            | Tailwind CSS 4 + `@theme` design tokens (`src/styles/global.css`) |
| Validation     | Zod (browser ↔ Worker contracts in `src/lib/contracts/`)          |
| Payments       | Square Web Payments SDK (loaded only on the booking payment step) |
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

## Environments & secrets

`wrangler.jsonc` holds **non-secret** public config. Secrets go through
`wrangler secret put SQUARE_ACCESS_TOKEN` (and same for webhook key / OAuth
material). All names are in `.env.example`. Server code fails *closed*: any
missing Square value makes booking endpoints answer 503 ("not yet available")
— the marketing site stays fully functional.

## Live

- Preview (current): https://essentialsamora.royal-mode-6adb.workers.dev
- Production (pending DNS transfer): https://www.essentialsamora.com

## Architecture & migration

See `docs/ARCHITECTURE.md`, `docs/SQUARE-ACCESS.md`, `docs/MIGRATION.md`,
`docs/TESTING.md`.
