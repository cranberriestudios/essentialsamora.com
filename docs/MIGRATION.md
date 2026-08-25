# Wix → Cloudflare Migration

## Data preservation (before Wix is cancelled)

- [ ] Export products CSV (Wix Stores)
- [ ] Export bookings + staff data
- [ ] Export contacts/customers CSV
- [ ] Export orders CSV
- [ ] Export/save blog content if any is worth keeping
- [ ] Download **original** media from Wix Media Manager (not resized derivatives)
- [ ] Archive all exports offline (migration archive)

Current images under `public/assets/img/` are **optimized derivatives**
generated from originals preserved in `media/originals/` via
`npm run images` (sharp). Media Manager originals still to fetch at cutover:
full photo library beyond the set already mirrored, plus any originals that
supersede the Wix-hosted copies (e.g. if larger versions exist).

## Imagery decisions

- Erika portrait, treatment room, dreamcatcher logo, product shots, and the
  Soluna room photo are **owner/business photography** — migrated and in use.
- `FB_IMG_1757948376803.jpg` (Erika's market booth with dog, sideways
  rotation) preserved at `media/originals/archive/` — genuine business-history
  artifact; candidate for an About-page "popping up since 2012" story slot
  pending Erika's approval (casual quality, needs rotation).
- "Citrus Fruits" (`11062b_ce2fd8513fae421187d7425625c8bcf9~mv2.jpg`) is Wix
  stock content — **not migrated**; reuse rights outside Wix unverified.
- Wix icon/social-sprite assets — not migrated; social links only once the
  owner supplies real profile URLs.

## URL inventory & disposition (Wix crawl)

| Wix URL | Status | New home |
| --- | --- | --- |
| `/` | 200 (said "under construction" — not migrated) | `/` (rebuilt) |
| `/book-online` | 200 | 301 → `/book/` (preserves printed business-card QR) |
| `/service-page/deep-tissue-swedish-massage` | 200 | 301 → `/massage/deep-tissue-swedish-massage/` |
| `/service-page/herbal-throw-cbd-or-arnica-infusion` | 200 | 301 → `/massage/herbal-throw/` |
| `/service-page/luminous-glow-red-light-therapy-1` | 200 | 301 → `/massage/luminous-glow-red-light-therapy/` |
| `/service-page/fragrant-flow-aromatherapy` | 200 | 301 → `/massage/fragrant-flow-aromatherapy/` |
| `/service-page/deep-dive-2-hour-restorative` | **404 on Wix** | 301 → `/massage/deep-dive/` (rebuilt correctly) |
| `/category/all-products` | 200 | 301 → `/shop/` |
| `/category/body-butters-oil` | 200 | 301 → `/shop/` |
| `/product-page/de-blest-body-butter` | 200 | 301 → `/shop/de-blest-body-butter/` |
| `/product-page/solar-flare` | 200 | 301 → `/shop/solar-flare/` |
| `/product-page/bengal-butter` | 200 | 301 → `/shop/bengal-butter/` |
| `/blog` | thin/empty | **intentional 404** — no equivalent content exists |
| `/portfolio` | Wix starter/under construction | **intentional 404** — not a real offering today |

Rationale: no blanket homepage redirects; dead Wix pages fall through to the
custom 404.

The printed business-card QR at `https://share.google/FRO1cdx0rCJv11Mzs`
resolves to `/book-online`. Preserve that path permanently so existing cards
continue directly into the booking flow.

## Cutover checklist (DNS transfer pending)

- [ ] Sandbox acceptance tests pass (docs/TESTING.md)
- [x] Production Square config + booking smoke test verified (2026-08-25)
- [x] CBD program approval verified before enabling CBD commerce (owner confirmed 2026-08-25)
- [ ] essentialsamora.com zone onboarded to Cloudflare; nameservers pointed
- [ ] Redirect Rule: apex `essentialsamora.com` → `https://www.essentialsamora.com`
- [ ] Custom domain attached to the `essentialsamora` Worker
- [ ] Post-cutover crawl: all new routes 200, all Wix URLs 301, zero internal 404s
- [ ] Lighthouse mobile+desktop vs Wix baseline; submit sitemap in Search Console
- [ ] Only then cancel Wix

DNS cutover is the only launch blocker currently known. The registrar/DNS
change is subject to a seven-day waiting period; keep the Workers preview live
and do not cancel Wix during that hold.
