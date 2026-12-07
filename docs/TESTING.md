# Testing

## Automated checks

Run the complete release gate from the repository root:

```sh
npm run check
npm run lint -- --quiet
npm test
npm run build
npm run test:e2e
git diff --check
```

- `npm run check`: Astro diagnostics and strict TypeScript.
- `npm run lint -- --quiet`: ESLint errors without the existing style-warning
  baseline.
- `npm test`: Vitest contracts, Square maps, environment failure modes, and
  store safety logic.
- `npm run build`: production Astro/Cloudflare bundle plus redirect/header
  parsing.
- `npm run test:e2e`: 66 desktop/mobile Playwright checks against
  `https://essentialsamora.royal-mode-6adb.workers.dev` by default. Set
  `BASE_URL` to test another deployed environment.

The E2E suite touches production-backed availability but does not complete a
booking or charge. Do not casually add tests that mutate production Square.

GitLab CI runs check, quiet lint, unit tests, and the production build before
the GitHub mirror job. Playwright remains a local/release gate because it tests
the deployed Worker rather than the checkout being built in CI.

## Verified production acceptance

Completed on 2026-08-25:

- Square Appointments Free reports booking enabled.
- All six configured service variations return live availability.
- The site created one accepted appointment with the expected service, time,
  duration, amount due at visit, customer, and Erika assignment.
- The test appointment was canceled and temporary customer records were
  removed.
- Invalid phone and email responses stop before appointment creation and return
  field-specific customer messages.
- Booking status, OAuth refresh, stale-slot rejection, and Worker-first API
  routing were verified in production.

## Manual booking regression checklist

Use production mutations only with owner authorization:

1. Confirm `/api/booking/status` returns `{"enabled":true}`.
2. Confirm each service duration maps to the intended Square variation.
3. Confirm only Square-provided times are displayed.
4. Submit one controlled appointment and verify staff, service, time, duration,
   price, and customer in Square Dashboard.
5. Repeat the identical operation ID and request; verify one appointment and a
   replayed confirmation.
6. Submit matching requests concurrently; verify only one caller acquires the
   operation lease and only one Square mutation sequence runs.
7. Change a request while retaining a pending operation ID; verify a safe
   conflict instead of another appointment.
8. Take a displayed slot in Square first; verify `SLOT_UNAVAILABLE` and refreshed
   times without losing customer details.
9. Cancel the controlled appointment and remove temporary customer data.

## Manual store-payment checklist

A real checkout creates a real order and charge. Perform it only with explicit
authorization and a valid payment method:

1. Confirm prices, taxes, stock, and totals come from Square.
2. Confirm duplicate product lines and unavailable inventory fail closed.
3. Change a Square price after quoting; verify checkout refreshes the total and
   returns to review rather than charging.
4. Verify a completed payment creates one pickup order and one receipt.
5. Simulate a lost response and retry the unchanged request; verify one payment.
6. Verify an unknown payment outcome blocks edits and warns against blind retry.
7. Refund the test transaction and cancel any abandoned test order.

## Cutover checks

After DNS moves from Wix:

1. Crawl all canonical pages and legacy redirects on the custom domain.
2. Verify the apex redirects to `https://www.essentialsamora.com`.
3. Confirm `/api/*` returns JSON rather than static 404 HTML.
4. Run mobile and desktop Lighthouse audits and archive only intentional
   release evidence outside the repository.
5. Inspect built HTML/client assets for secret values before final sign-off.

## Booking reliability and production monitoring

Cloudflare invokes the private scheduled worker every 15 minutes. It renews the
buyer-level OAuth access token around day six, checks the merchant, application,
scope and expiry with Square, and retries failed maintenance on subsequent ticks.
An emergency refresh is still available in the booking creation path. A fully
revoked grant requires owner reauthorization; never delete the stored grant
automatically, never broaden scopes, and do not upgrade the Square plan for this.

The public booking status endpoint is read-only, non-cacheable and returns
`enabled` and `renewalHealthy`. The latter becomes false when renewal is
overdue (around day eight) even if the current access token still works.
Failed status checks log only sanitized error categories.

`npm run test:booking:canary` checks the live public domain and real Square
availability without creating a booking, customer or charge. An empty calendar
response is valid; it must still be a successful, well-formed Square response.
Run it after each deployment and every 15 minutes through the GitHub Actions workflow (GitHub schedules may be delayed).
Use GitHub Actions failure notifications and Cloudflare Workers observability
for alerts; ensure these notifications are enabled for the responsible operator.

GitHub deployment is a temporary operator-authorized path while GitLab is behind.
The workflow accepts the existing CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
secrets, or the existing CLOUDFLARE_API_KEY/CLOUDFLARE_EMAIL pair with the account ID.
SQUARE_CONTENT_EXPORT_TOKEN enables catalog refresh using SQUARE_CONTENT_URL
(default: the protected production catalog-export endpoint). If the export token
is unavailable, the workflow uses the checked-in catalog snapshot, consistent
with the existing GitLab build fallback, and emits an explicit warning. It never copies
Square OAuth or commerce credentials out of Cloudflare. Preserve the existing
Cloudflare Worker bindings and secrets. Reconcile the GitHub commit into GitLab
before re-enabling the forced mirror to avoid losing this fix.

The unlisted, noindex `/booking-status/` page provides a live visual status
light: green only after authorization, renewal and availability pass; amber
when renewal is overdue/unverified; red when availability or authorization
fails; gray until checked. It polls once per minute while open and never
creates appointments or charges. Scheduled canary failures open one GitHub
incident issue; a later successful canary closes it with a recovery record.
Watch repository issues and Actions failures for notifications. A green light
does not prove a booking write; use a controlled acceptance test for that.

The deploy job selects the GitHub `production` environment, so existing environment-scoped credentials are available. Account ID and email may be configured as secrets or variables. If credentials are defined at organization level, authorize this repository to use them. Never commit secret values.
