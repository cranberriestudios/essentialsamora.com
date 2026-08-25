import { expect, test } from "@playwright/test";

/** Static surface smoke test — runs against any BASE_URL (default: workers.dev preview). */
const routes = [
  "/",
  "/massage/",
  "/massage/deep-tissue-swedish-massage/",
  "/massage/herbal-throw/",
  "/massage/luminous-glow-red-light-therapy/",
  "/massage/fragrant-flow-aromatherapy/",
  "/massage/deep-dive/",
  "/shop/",
  "/shop/de-blest-body-butter/",
  "/shop/solar-flare/",
  "/shop/bengal-butter/",
  "/book/",
  "/about/",
  "/contact/",
  "/policies/",
  "/terms/",
  "/privacy/",
  "/shipping-returns/",
  "/qrcodes/",
];

test.describe("site surface", () => {
  for (const route of routes) {
    test(`${route} returns 200 with one h1`, async ({ page }) => {
      const res = await page.goto(route);
      expect(res?.status(), route).toBe(200);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("banner").getByRole("link", { name: /Essentials Amora.*home/i })).toBeVisible();
    });
  }

  test("legacy Wix URLs redirect", async ({ page }) => {
    const res = await page.goto("/book-online/");
    expect(res?.status()).toBe(200);
    expect(page.url()).toContain("/book/");
  });

  test("unknown route shows custom 404", async ({ page }) => {
    const res = await page.goto("/definitely-not-a-page");
    expect(res?.status()).toBe(404);
    await expect(page.locator("h1")).toContainText("drifted away");
  });

  test("homepage has no Wix remnants", async ({ page }) => {
    await page.goto("/");
    const html = await page.content();
    expect(html).not.toContain("wixstatic.com");
    expect(html).not.toContain("wix.com");
  });

  test("homepage presents maker, products, then massage", async ({ page }) => {
    await page.goto("/");
    const headings = await page.locator("main h1, main h2").allTextContents();
    expect(headings.indexOf("Handcrafted body care")).toBeGreaterThan(headings.indexOf("Made by hand. Rooted in care."));
    expect(headings.indexOf("Restorative care, shaped around you")).toBeGreaterThan(headings.indexOf("Handcrafted body care"));
  });

  test("product cards expose one details control", async ({ page }) => {
    await page.goto("/");
    for (const card of await page.locator("[data-product-card]").all()) {
      await expect(card.getByRole("button", { name: "More details" })).toHaveCount(1);
    }
    for (const card of await page.locator("[data-service-card]").all()) {
      await expect(card.getByRole("button", { name: "More details" })).toHaveCount(1);
    }
  });

  test("cart works from previews, cards, and product pages", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Preview Solar Flare" }).click();

    const dialog = page.getByRole("dialog", { name: "Solar Flare" });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    expect(box!.height).toBeLessThanOrEqual(viewport!.height * 0.84);

    await dialog.getByRole("button", { name: "Add to cart" }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.locator("[data-cart-flyer]")).toBeAttached();
    await expect(page.locator("[data-cart-target]:visible span")).toHaveText("1");
    await expect(page.locator('[data-product-card="solar-flare"]').getByRole("button", { name: "Add another (1)" })).toBeVisible();
    await expect(page.locator("[data-cart-flyer]")).toHaveCount(0, { timeout: 2_000 });

    await page.locator('[data-product-card="solar-flare"]').getByRole("button", { name: "Add another (1)" }).click();
    await expect(page.getByRole("dialog", { name: "Solar Flare" })).not.toBeVisible();
    await expect(page.locator("[data-cart-target]:visible span")).toHaveText("2");

    await page.goto("/shop/solar-flare/");
    await page.getByRole("button", { name: "Add another (2)" }).click();
    await expect(page.locator("[data-cart-target]:visible span")).toHaveText("3");
    await page.getByRole("link", { name: "View cart" }).click();
    await expect(page.getByRole("heading", { name: "3 items" })).toBeVisible();
  });

  test("footer exposes legal links + cranberrie signature", async ({ page }) => {
    await page.goto("/");
    const footer = page.locator("footer");
    const legal = footer.getByRole("navigation", { name: "Legal" });
    for (const label of ["Terms", "Privacy", "Booking Policies", "Shipping & Returns", "Contact"]) {
      await expect(legal.getByRole("link", { name: label })).toBeVisible();
    }
    const sig = footer.locator('a[href="https://cranberriestudios.com"]');
    await expect(sig).toBeVisible();
    await expect(sig).toHaveAttribute("href", "https://cranberriestudios.com");
    await expect(sig.locator(".font-extrabold")).toHaveText("cranberrie");
    await expect(sig.locator(".font-extralight")).toHaveText("studios");
    await expect(footer.getByText(`© ${new Date().getFullYear()}. All rights reserved.`)).toBeVisible();
    await expect(footer.getByText(/Essentials Amora.*All rights reserved/i)).toHaveCount(0);
  });

  test("SEO and utility-page metadata are explicit", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", "https://www.essentialsamora.com/assets/img/share/essentials-amora.jpg");
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");

    await page.goto("/qrcodes/");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,follow");
  });

  test("QR library exposes verified raw and print graphics", async ({ page }) => {
    await page.goto("/qrcodes/");
    await expect(page.getByRole("heading", { name: "Printable QR graphics" })).toBeVisible();
    await expect(page.locator('img[alt^="Print-ready QR code"]')).toHaveCount(4);

    for (const slug of ["booking", "google-review", "directions", "website"]) {
      await expect(page.locator(`a[href="/qrcodes/print/qrcode_print-${slug}.png"]`).first()).toBeVisible();
      await expect(page.locator(`a[href="/qrcodes/raw/qrcode_${slug}.png"]`)).toBeVisible();
    }
  });

  test("parenthetical service qualifiers start on a new line", async ({ page }) => {
    await page.goto("/massage/luminous-glow-red-light-therapy/");
    await expect(page.locator("h1 > span")).toHaveText(["Luminous Glow", "(Red Light Therapy)"]);

    await page.goto("/massage/");
    await page.getByRole("button", { name: "Preview Luminous Glow (Red Light Therapy)" }).click();
    await expect(page.getByRole("dialog", { name: "Luminous Glow (Red Light Therapy)" }).locator("h2 > span")).toHaveText([
      "Luminous Glow",
      "(Red Light Therapy)",
    ]);
  });

  test("contact exposes a map and direct directions links", async ({ page }) => {
    await page.goto("/contact/");
    await expect(page.getByTitle(/Map showing the Essentials Amora studio/i)).toBeVisible();
    await expect(page.getByRole("link", { name: /Get directions/i }).first()).toHaveAttribute("href", /google\.com\/maps/);
  });

  test("verified Google profile and review links use the exact place", async ({ page }) => {
    await page.goto("/contact/");
    await expect(page.getByRole("link", { name: /Open Soluna Touch Therapy address/i })).toHaveAttribute("href", /query_place_id=ChIJZWVdeSGl6IgRp5PbarHYKtE/);

    const footer = page.locator("footer");
    await expect(footer.getByRole("link", { name: "Leave a Google review" })).toHaveAttribute("href", /placeid=ChIJZWVdeSGl6IgRp5PbarHYKtE/);
  });
});

test.describe("booking flow shell", () => {
  test("book page mounts, service preselect works via query param", async ({ page }) => {
    await page.goto("/book/?service=deep-dive");
    await expect(page.getByRole("heading", { name: /pick a date & time/i })).toBeVisible({
      timeout: 15_000,
    });
  });
});
