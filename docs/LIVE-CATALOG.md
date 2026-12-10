# Live Square catalog

Square is the source of truth for online services and products. The home,
massage, service-detail, booking, shop, product-detail and cart routes render
against the current Square catalog at request time. Prices, descriptions,
durations, images and publishable items update on the next page load without
a rebuild. Square's existing Worker access token is used server-side only.

Erika can edit Items and Services in Square. For appointments, enable "Bookable
by Customers Online", assign the service to the studio/location and Erika,
and provide a fixed USD price. Disable or archive variations to remove them.
The booking endpoints independently resolve the current variation on every
new request; a stale link cannot book a removed duration. New fixed-price
regular products are listed per sellable variation. Variable-price items,
archived items, deleted items and items restricted to another location are
not published. New items require a description and image, matching the existing website publication policy;
known slugs and owner photography are retained where available. Checkout
continues to verify Square inventory, tax, order total and payment status.

No webhook or rebuild is needed; the verified webhook continues accepting
events but no longer starts a content rebuild. A temporary Square outage
fails closed rather than publishing old prices or bookable durations.
The public read-only /api/catalog returns only normalized website content.

Run npm test, npm run check, npm run build and npm run test:booking:canary.
The canary discovers a current live service dynamically rather than depending
on a specific duration remaining in the catalog. It logs service durations
and prices and does not create appointments, customers or payments.

After deploying verify the owner's 90-minute option and removal of 120-minute
options against the live catalog. Do not hardcode either rule: Erika must be
free to reintroduce an option later from Square.
