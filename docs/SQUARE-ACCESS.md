# Square Access Status

Current state: **PENDING — invitation sent to business owner.**

An email has been sent to the owner requesting team/developer access for
Joseph Gettings, Developer Console access, Appointments/Items/Customers/
Orders access, a Square booking URL (reference/fallback only), and CBD
program confirmation.

## When the invitation arrives — access inspection checklist

1. Accept invitation; record which Square seller account was joined.
2. Record granted permission set (Developer? Appointments? Items?).
3. Check Developer Console accessibility; can we create an application?
4. Check Sandbox and Production environment access.
5. Resolve the Essentials Amora **location** (name, id, address).
6. Check Catalog / Appointments / Customers visibility.
7. Confirm **CBD program approval status** — LAUNCH BLOCKER if unresolved;
   CBD checkout stays disabled until approved.
8. Report exactly what exists and what's missing (blocker format below).

## Auth decision (record outcome here)

- [ ] Case A — application inside the Essentials Amora seller account, single
      merchant: personal access token, stored as Cloudflare secret,
      rotation procedure documented here.
- [ ] Case B — application owned by a developer account: Square OAuth,
      least-privilege scopes (`MERCHANT_PROFILE_READ`, `ITEMS_READ`,
      `CUSTOMERS_READ/WRITE`, `APPOINTMENTS_READ/WRITE`,
      `APPOINTMENTS_ALL_READ`, `APPOINTMENTS_BUSINESS_SETTINGS_READ`,
      `PAYMENTS_READ/WRITE`, `ORDERS_READ/WRITE` as needed). No
      `APPOINTMENTS_ALL_WRITE`, no banking/payout scopes.

Decision + date: _pending_

## Inventory to capture (feeds src/data/square-map.ts + wrangler vars)

- [ ] Production + Sandbox `SQUARE_APPLICATION_ID`
- [ ] `SQUARE_LOCATION_ID` (both environments)
- [ ] `SQUARE_TEAM_MEMBER_ID` (bookable practitioner)
- [ ] Catalog variation IDs per service+duration:
  - [ ] deep-tissue-swedish-massage : 60 / 90 / 120
  - [ ] herbal-throw : 60
  - [ ] luminous-glow-red-light-therapy : 60
  - [ ] fragrant-flow-aromatherapy : 60
  - [ ] deep-dive : 120
- [ ] Staff↔service assignments, working hours, buffers (Square Dashboard)
- [ ] Plan check: Square Appointments **Free** suffices if buyer-level
      booking operations work; do not upgrade to Plus for API access alone
      (Google Calendar sync alone is not worth $49/mo).
- [ ] Webhooks: create endpoint → signature key → set `SQUARE_WEBHOOK_URL`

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
