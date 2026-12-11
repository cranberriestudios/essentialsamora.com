# Architecture

## Topology

```text
Browser
├── Prerendered Astro marketing, service, product, legal, and brand pages
├── BookingFlow.vue on /book/
│   └── service → customer details → date/time → confirmation
├── CartView.vue on /cart/
│   └── cart → pickup details → Square Web Payments → confirmation
└── Same-origin /api/* requests
          │
          ▼
Cloudflare Worker (Astro on-demand routes; runs before static assets for /api/*)
├── GET  /api/booking/status
├── POST /api/booking/availability
├── POST /api/booking/create
├── POST /api/store/quote
├── POST /api/store/checkout
├── GET  /api/config
├── GET  /api/square/oauth/{connect,callback}
└── POST /api/square/webhook
          │
          ▼
Square REST APIs + Cloudflare KV
          │
          ▼
Square Dashboard (business system of record)
```

Square is infrastructure, not navigation. Customers remain on the Essentials
Amora site throughout booking and product checkout.

## System-of-record boundaries

| Concern | Owner |
| --- | --- |
| Site design, editorial framing, and code | GitLab repository |
| Published item/service names, descriptions, images, and prices | Square Catalog |
| Service and product prices | Square Catalog |
| Service duration and bookability | Square Catalog/Appointments |
| Appointment schedule | Square Bookings |
| Product availability and inventory | Square Catalog/Inventory |
| Customer CRM | Square Customer Directory |
| Orders and payment records | Square Orders/Payments |
| Business administration | Square Dashboard/App |

`npm run square:sync` still produces a checked-in build snapshot, but the
deployed Worker no longer depends on it for routine changes. Catalog pages read
the normalized Square catalog from the `SQUARE_CATALOG` KV binding at request
time: a cache hit at most 60 seconds old is served, and a stale or invalidated
entry is rebuilt from Square. Square changes therefore appear on the next page
load (webhook invalidation) or within 60 seconds without a rebuild or deploy.
The 15-minute scheduled handler refreshes the cache as a safety net.

Existing and newly published Square items are normalized into the site's stable
card and detail-page presentation; the Worker still resolves transactional
catalog objects and totals from Square at the moment of booking or checkout.
The snapshot is a build artifact and last-resort fallback, not an independently
editable catalog. Existing owner photography remains as a fallback when a mapped
Square item has no image; new services fall back to the studio photograph so a
Square-only addition is publishable. New products still require an image,
description, fixed price, and location-visible variation. Square's
`ecom_visibility`, `is_archived`, `available_for_booking`, and `sellable`
switches are honored. A service is offered for online booking only when Square
explicitly marks every published variation as available for booking; otherwise
the site keeps the service visible with a call-to-book action, so a
half-configured Square item never produces a booking flow that Square rejects.

## Authentication

The personal access token is server-only and handles catalog, customers,
availability, orders, inventory, and payments. Appointment creation uses a
separate buyer-level OAuth token restricted to `APPOINTMENTS_WRITE`, which is
required for booking writes on Square Appointments Free.

OAuth state and tokens are stored in the `SQUARE_BOOKING_OAUTH` Cloudflare KV
binding. The callback consumes one-time state and rejects a merchant mismatch.
The connect route is disabled after authorization. Public status and
availability requests check that an authorization exists without refreshing
it; booking creation refreshes the token when necessary.

## Booking orchestration

Appointments support optional full prepayment while retaining pay-at-visit.
`/api/booking/create` performs these steps:

1. Validate the browser request with the shared Zod contract.
2. Resolve the configured Square service variation.
3. Check Square's business booking status and obtain the OAuth token.
4. Re-search the exact selected time because displayed availability is not a
   reservation.
5. Rate-limit new operations using hashed hourly IP and email buckets.
6. Atomically acquire a pending operation lease before any customer or booking
   mutation.
7. Resolve authoritative price, duration, currency, and catalog version.
8. Find the customer by email or create one idempotently.
9. For Pay Now, authorize the catalog-derived total without capturing it and
   persist the payment ID in private operation state.
10. Create the appointment with the persisted operation ID and persist its ID
   and version.
11. For Pay Now, capture the authorization after the booking exists.
12. Persist and return the sanitized confirmation.

Pending retries with the same request fingerprint bypass step 4. Only the D1
lease owner may replay the same Square idempotency keys; concurrent callers wait
for its result, and an expired lease can be taken over. This handles a lost HTTP
response after Square created an appointment: the occupied slot does not block
reconciliation, and a completed D1 result can be returned directly. Completion
and definitive-failure cleanup are fenced by fingerprint and owner token. A
changed request cannot reuse a pending operation ID. Completed records expire
after 48 hours. Private saga state lets an expired lease reconcile the same
authorization and booking without retaining card tokens or creating duplicate
payments. Definitive booking failures void an authorization. Any unresolved
capture after booking fails closed for manual review rather than risking a
second charge or canceling an appointment whose payment state is uncertain.

## Store checkout orchestration

Store checkout is studio-pickup-only:

1. Quote and validate catalog objects, location availability, inventory, tax,
   quantities, and totals with Square.
2. Tokenize payment details in the browser with Square Web Payments.
3. Revalidate inventory and create an idempotent pickup order.
4. Reject and refresh the browser quote if the authoritative total changed.
5. Find or create the customer idempotently.
6. Complete the payment against the order.
7. Cancel the unpaid order after a definitive pre-payment or payment failure.

The browser retains the exact source token and operation ID after an unknown
network result, allowing an identical idempotent retry. It prevents order edits
during that reconciliation. A definitive response clears that token and uses a
new operation ID for any corrected request. `PENDING`, `APPROVED`, network,
rate-limit, and server-error payment outcomes are treated as unknown and must
not be blindly retried with changed data.

## Error contract

Booking errors use a stable code, a customer-safe message, and an optional
customer field:

```json
{
  "error": {
    "code": "VALIDATION",
    "message": "Please enter a valid phone number",
    "field": "phone"
  }
}
```

The UI focuses rejected contact fields, refreshes stale availability and
quotes, and distinguishes definitive failures from unknown outcomes. Program
logic uses codes, not message text. Server logs contain pipeline stage, HTTP
status, Square codes, and field names, but no access tokens, card data, contact
values, or raw Square error details.

## Cloudflare routing and storage

Cloudflare Assets must retain `run_worker_first: ["/api/*"]`; otherwise a valid
API route can return the static 404 page before Astro runs. Transactional
responses use `Cache-Control: no-store`.

KV stores OAuth state and tokens. The strongly consistent D1 database stores
short-lived booking and checkout operation states so retries and page reloads
can be reconciled safely. It is not a second calendar, order ledger, or source
of truth; operation records exist only to coordinate idempotent mutations.
Five-minute owner leases serialize matching writes and allow an abandoned
operation to be retried safely; completed records expire after 48 hours. Apply
repository D1 migrations before deploying Worker code that uses a new schema.

## Webhooks

The webhook endpoint verifies
`base64(HMAC-SHA256(key, webhookUrl + rawBody))` against
`x-square-hmacsha256-signature` with a constant-time comparison. It logs event
type only and responds quickly. Square remains authoritative; webhook payloads
are not used as a parallel transactional database.

Signed `catalog.version.updated` and `location.updated` events delete the
`SQUARE_CATALOG` KV entry, so the next page load reads Square immediately. Other
event types are acknowledged without touching the cache. The scheduled handler
also refreshes the cache every 15 minutes, which covers projects where the
webhook subscription is not configured.

GitLab retrieves catalog objects from the bearer-protected
`/api/square/content` endpoint during builds. This keeps `SQUARE_ACCESS_TOKEN`
exclusively in Cloudflare while allowing CI to produce the fallback snapshot.
The export contains catalog objects and the configured location ID only; it
never includes credentials, customers, appointments, orders, or payments.
