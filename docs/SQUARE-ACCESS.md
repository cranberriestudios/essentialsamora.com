# Square Access Status

Current state: **ACTIVE — production booking is operational.**

Square Appointments Free was activated on 2026-08-25. The dashboard calendar
loads, automatic booking acceptance is enabled, and the Square booking site
lists five services. Erika Gettings (`TM2pqfGZNcyRsP-Z`) is enabled for online
booking with all configured services and weekday bookable hours. The developer
profile remains available for dashboard administration but is not bookable by
customers online.

The integration uses an OAuth token scoped to buyer-level
`APPOINTMENTS_WRITE`, so it does not require paid seller-level writes. The
commerce token remains separate. OAuth access and refresh tokens are stored in
the `SQUARE_BOOKING_OAUTH` Cloudflare KV namespace and refreshed before expiry.
The callback rejects credentials for any merchant other than the configured
Essentials Amora merchant.

Square's production Business Booking Profile API reports
`booking_enabled: true`, and all six configured service variations return live
availability. On 2026-08-25, the production website created booking
`8qojcctlrrd5wq`; Square Dashboard showed it as an accepted Deep Tissue /
Swedish Massage appointment assigned to Erika Gettings. The test appointment
was then canceled and both temporary customer profiles were deleted.

An email has been sent to the owner requesting team/developer access for
Joseph Gettings, Developer Console access, Appointments/Items/Customers/
Orders access and a Square booking URL (reference/fallback only).

CBD program status: **APPROVED — confirmed by the owner on 2026-08-25.**
Online CBD commerce is enabled.

## Production booking lessons

These details are load-bearing. Preserve them when changing the booking flow.

### Appointments Free requires buyer-level OAuth for booking writes

The existing personal access token is appropriate for catalog, customer,
availability, and commerce operations, but it did not make production booking
writes available on the Free plan. The working solution is a separate OAuth
grant restricted to `APPOINTMENTS_WRITE`. Do not upgrade the Square plan or add
broad OAuth scopes solely to restore this integration.

OAuth state and tokens live in the `SQUARE_BOOKING_OAUTH` KV namespace.
Strongly consistent booking and checkout reconciliation records live in the
`OPERATIONS_DB` D1 database. The callback validates the returned merchant
before storing credentials, and the server refreshes the access token before
expiry. The OAuth connect route returns 404 after authorization so
anonymous requests cannot create state records. To reauthorize, remove the
stored `booking-token` immediately before using the connect route. If
availability works but booking creation returns authorization errors, inspect
the OAuth grant and KV token first rather than changing catalog or staff
configuration.

### Cloudflare Assets can intercept API routes

The Worker originally returned the static site's 404 page for valid `/api/*`
requests even though the Astro API routes existed. Cloudflare Assets was
handling the request before the Worker. The fix is the `run_worker_first`
setting for `/api/*` in `wrangler.jsonc`. If an API request unexpectedly returns
HTML or the custom 404 page, verify the generated Wrangler configuration still
contains this rule before debugging Square.

### Square validates contact data more strictly than syntax alone

Square rejected the placeholder phone `1231231234` with
`INVALID_PHONE_NUMBER` and rejected a reserved `example.com` address as a bad
email. Both failures occurred while saving customer data, before an appointment
was created. Shared browser/server validation catches clearly implausible phone
numbers, but Square remains authoritative for whether contact data is accepted.

`SquareApiError` retains Square error codes and field names so
`/api/booking/create` can return a customer-safe error contract:

```json
{
  "error": {
    "code": "VALIDATION",
    "message": "Please enter a valid phone number",
    "field": "phone"
  }
}
```

The optional `field` value lets the booking UI return to **Your details** and
focus the rejected input. Phone and email failures have specific instructions.
Taken slots return the customer to refreshed availability. Catalog, customer,
authorization, rate-limit, and booking failures use distinct messages that say
whether an appointment was created. Raw Square details are logged server-side
but are never shown to customers.

### Retry idempotency depends on whether the result is known

After a definitive API error response, the UI creates a new operation ID before
retrying. This is necessary when a customer corrects contact data or chooses a
different slot because reusing an idempotency key with a changed request can be
rejected by Square.

After a network failure with an unknown result, the UI retains the original
operation ID. Reusing that key prevents an uncertain retry from creating a
duplicate customer or appointment. A strongly consistent pending D1 record
lets the server skip the now-stale availability check and replay the exact
Square idempotency keys. An atomic owner lease ensures only one matching caller
can mutate Square; completion and cleanup require that owner's token. Completed
confirmations are replayed directly. The browser keeps the operation ID across
reloads so it can recover a completed confirmation or block a conflicting
mutation. The network error also tells the customer to check for a confirmation
before retrying. Do not replace this distinction with a new key for every
submission.

### Production verification record

The end-to-end test booking proved that the website can create an accepted
appointment on Erika's production Square calendar with the expected service,
time, duration, price, customer, and staff assignment. The appointment was
canceled after verification. Subsequent validation probes stopped before
booking creation and therefore did not create appointments.

### Appointment communications

Verified in the production Square Dashboard on 2026-08-25:

- Customer SMS reminders are enabled one hour before the appointment.
- Customer email reminders are enabled one day before the appointment.
- Custom SMS copy is unavailable on Appointments Free; Square requires Plus at
  $49/month/location. Keep the default SMS rather than starting a paid trial.
- The accepted-appointment email and reminder email include warm, concise
  Soluna Touch Therapy branding, appointment date/time, studio address,
  pay-at-visit guidance, and the business contact number. This copy must be
  revised before optional appointment prepayment is enabled in production.
- Erika's team profile has both email and SMS booking notifications enabled.
  Both settings persisted after a dashboard reload.
- Erika is bookable for all six configured service variations and appointments
  are assigned to her Square calendar.
- Erika's team invitation is still pending. She must accept the resent Square
  invitation before relying on personal Dashboard/app access to that calendar.

Square's default SMS uses `business.name`, which remains Essentials Amora for
merchant and store consistency. Do not rename the merchant/location solely to
change appointment SMS branding because that would also affect product orders
and receipts.

When troubleshooting production, check in this order:

1. Confirm `/api/booking/status` returns `{"enabled":true}`.
2. Confirm `/api/*` returns JSON rather than a static HTML response.
3. Confirm the service variation is mapped and assigned to Erika in Square.
4. Confirm Square returns the selected time from availability immediately
   before booking.
5. Inspect the API error `code` and optional `field`; do not rely on message
   text for program logic.
6. Check server logs for the pipeline stage, Square status, codes, and fields.
7. Only make another production booking test when the earlier checks cannot
   isolate the issue, then cancel it and remove any temporary customer record.

## When the invitation arrives — access inspection checklist

1. Accept invitation; record which Square seller account was joined.
2. Record granted permission set (Developer? Appointments? Items?).
3. Check Developer Console accessibility; can we create an application?
4. Check Sandbox and Production environment access.
5. Resolve the Essentials Amora **location** (name, id, address).
6. Check Catalog / Appointments / Customers visibility.
7. [x] Confirm **CBD program approval status** — approved 2026-08-25.
8. Report exactly what exists and what's missing (blocker format below).

## Auth decision (record outcome here)

- [x] Case A — application inside the Essentials Amora seller account, single
      merchant: personal access token, stored as Cloudflare secret,
      used for commerce, catalog, customers, and availability.
- [x] Case B — OAuth is additionally required for Free-plan booking writes.
      The OAuth token is restricted to `APPOINTMENTS_WRITE`; no seller-level,
      banking, payout, payment, order, customer, or catalog scopes are granted.

Decision + date: hybrid personal-token plus least-privilege OAuth, 2026-08-25.

## Inventory to capture (feeds src/data/square-map.ts + wrangler vars)

- [x] Production `SQUARE_APPLICATION_ID`: `sq0idp-VW4LUKsP2oypS5OkFEkq_A`
- [x] Production `SQUARE_LOCATION_ID`: `2F9HPNVJ720WW`
- [x] Production `SQUARE_TEAM_MEMBER_ID`: `TM2pqfGZNcyRsP-Z` (Erika Gettings)
- [x] Production catalog variation IDs for six configured service/duration options
- [x] Staff↔service assignments and working hours (Square Dashboard)
- [x] Plan check: Square Appointments **Free** supports the verified buyer-level
      booking operation; do not upgrade to Plus for API access alone
      (Google Calendar sync alone is not worth $49/mo).
- [ ] Webhooks: create endpoint → signature key → set `SQUARE_WEBHOOK_URL`
- [ ] Subscribe to `catalog.version.updated` and `location.updated`. A signed
      event clears the `SQUARE_CATALOG` KV cache; the next page load reads
      Square. Without the subscription the 15-minute scheduled refresh still
      applies, and the cache never serves content older than 60 seconds.
- [ ] Configure protected GitLab variables `SQUARE_ENVIRONMENT`,
      `SQUARE_CONTENT_URL`, `SQUARE_CONTENT_EXPORT_TOKEN`,
      `CLOUDFLARE_API_TOKEN`, and `CLOUDFLARE_ACCOUNT_ID` so pipelines can
      produce the fallback snapshot and deploy. Store the matching
      `SQUARE_CONTENT_EXPORT_TOKEN` as a Cloudflare Worker secret; do not copy
      `SQUARE_ACCESS_TOKEN` into GitLab.
- [ ] Confirm the Worker has the `SQUARE_CATALOG` KV binding (same namespace as
      OAuth, key prefix `catalog:content:v1`).

## Blocker report format

```
BLOCKER
Operation attempted:
Exact resource/permission required:
Exact Square error:
Access/config that currently exists:
Smallest owner action to unblock:
Where in Square the owner does it:
```
