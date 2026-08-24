# Architecture

## Topology

```
Browser (essentialsamora.com)
├── Static HTML/CSS/images (prerendered Astro pages)
│     Home, Massage ×5, Shop ×3, About, Contact, Policies, Book
│
├── BookingFlow.vue island (only on /book/)
│     service → date/time → details → payment → confirmation
│
└── Square Web Payments SDK (lazy-loaded in payment step only)
          │
          ▼ (HTTPS, same origin)
Cloudflare Worker (Astro /api/*, on-demand)
  ├── GET  /api/config                    public Square app/location ids
  ├── POST /api/booking/availability      Square availability/search proxy
  ├── POST /api/booking/create            transactional booking + payment
  └── POST /api/square/webhook            verified event sink
          │
          ▼
   Square REST (Bookings, Customers, Catalog, Payments)
          │
          ▼
   Square Dashboard (owner's admin UI — system of record)
```

## System-of-record boundaries

| Concern                         | Owner                       |
| ------------------------------- | --------------------------- |
| Site content / design / code    | This Git repository         |
| Service prices, durations, bookability | Square Catalog         |
| Appointment schedule            | Square Bookings             |
| Customer CRM                    | Square Customer Directory   |
| Payment records                 | Square Payments             |
| Owner admin UI                  | Square Dashboard/App        |

`src/data/services.ts` / `src/data/products.ts` are **display copies**; the
Worker resolves the authoritative price from Catalog during booking.

## Booking create orchestration (load-bearing)

1. Zod-validate input (no browser prices/ids trusted).
2. Map `serviceKey` → Square variation id (`src/data/square-map.ts`).
3. Re-search availability around the chosen `startAt`; 409 `SLOT_UNAVAILABLE`
   if it vanished (displayed availability is not a reservation).
4. `getServiceVariation` → authoritative amount/currency/duration/version.
5. Find customer by email (server-side), else create.
6. `POST /v2/payments` with `autocomplete:false` (authorization hold).
7. `POST /v2/bookings`. On success → `payments/{id}/complete`.
   On failure → `payments/{id}/cancel` (void the hold, customer not charged).
8. Respond with a sanitized `BookingConfirmation`.

All mutation calls use server-generated `crypto.randomUUID()` idempotency keys.
The UI disables submit while in flight and treats `SLOT_UNAVAILABLE` as
recoverable (returns to time selection preserving customer details).

## Error taxonomy

`VALIDATION`, `SERVICE_NOT_CONFIGURED`, `SLOT_UNAVAILABLE`, `PAYMENT_DECLINED`,
`PAYMENT_FAILED`, `BOOKING_FAILED`, `SQUARE_UNAVAILABLE`, `CONFIGURATION` —
mapped to customer-safe messages at the edge. Raw Square errors never reach the
browser; logs carry codes/status only (no PII, tokens, or card data).

## Webhooks

Signature: `base64(HMAC-SHA256(key=SQUARE_WEBHOOK_SIGNATURE_KEY, msg=webhookUrl+rawBody))`
vs `x-square-hmacsha256-signature`, constant-time compare, else 401.
Handlers are idempotent, log event type only, answer 200 fast. No persistence
(initially) — Square remains authoritative.
