# Wix → Cloudflare Migration

## Data preservation (before Wix is cancelled)

- [ ] Export products CSV (Wix Stores)
- [ ] Export bookings + staff data
- [ ] Export contacts/customers CSV
- [ ] Export orders CSV
- [ ] Export/save blog content if any is worth keeping
- [ ] Download **original** media from Wix Media Manager (not resized derivatives)
- [ ] Archive all exports offline (migration archive)

Current images under `public/assets/img/` were sourced from the live site as a
stopgap; replace with Media Manager originals during cutover prep.

## URL inventory & disposition (Wix crawl)

| Wix URL | Status | New home |
| --- | --- | --- |
| `/` | 200 (said "under construction" — not migrated) | `/` (rebuilt) |
| `/book-online` | 200 | 301 → `/massage/` |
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

## Cutover checklist (DNS transfer pending)

- [ ] Sandbox acceptance tests pass (docs/TESTING.md)
- [ ] Production Square config + smoke test authorized by owner
- [ ] CBD program approval verified before enabling CBD commerce
- [ ] essentialsamora.com zone onboarded to Cloudflare; nameservers pointed
- [ ] Redirect Rule: apex `essentialsamora.com` → `https://www.essentialsamora.com`
- [ ] Custom domain attached to the `essentialsamora` Worker
- [ ] Post-cutover crawl: all new routes 200, all Wix URLs 301, zero internal 404s
- [ ] Lighthouse mobile+desktop vs Wix baseline; submit sitemap in Search Console
- [ ] Only then cancel Wix
