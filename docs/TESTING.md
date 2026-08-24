# Testing

## Layers

1. **Unit (Vitest)** — `tests/unit/`: Zod contract validation, fail-closed env,
   square-map behavior. `npm test`
2. **E2E (Playwright)** — `tests/e2e/`: static surface smoke + booking flow.
   `BASE_URL=https://essentialsamora.royal-mode-6adb.workers.dev npm run test:e2e`
3. **Square Sandbox acceptance** — manual/Playwright against sandbox env.
4. **Production smoke** — owner-authorized, after real config.

## Sandbox acceptance checklist (before production)

- [ ] Availability returns only genuinely available times
- [ ] Service duration maps to correct Square variation
- [ ] Price comes from Catalog, not the browser
- [ ] Happy path: one appointment created, dashboard shows it
- [ ] Duplicate submission (`dblclick`, refresh/back, retry) → one booking, one charge
- [ ] Failed payment → no booking
- [ ] Failed booking after authorization → payment voided (verify in dashboard)
- [ ] Stale slot (take the slot in dashboard first) → clean 409 UX
- [ ] Confirmation shows correct date/time/timezone (America/New_York)
- [ ] Customer Directory gains/updates the customer (no duplicates on repeat book)
- [ ] Mobile viewport end-to-end

## Production smoke test (owner-authorized)

1. Production app id / location id / team member id verified against dashboard.
2. Controlled real booking + real card; verify appointment, customer, payment.
3. Void/refund the test; confirm confirmations/reminders deliver.
4. Verify redirects + custom 404 on the live domain.
5. `curl` the deployed bundle/pages and confirm no Square token leaks anywhere
   (client bundle, HTML, source maps).
