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
];

test.describe("site surface", () => {
  for (const route of routes) {
    test(`${route} returns 200 with one h1`, async ({ page }) => {
      const res = await page.goto(route);
      expect(res?.status(), route).toBe(200);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("header nav a", { hasText: "Book Now" })).toBeVisible();
    });
  }

  test("legacy Wix URLs redirect", async ({ page }) => {
    const res = await page.goto("/book-online/");
    expect(res?.status()).toBe(200);
    expect(page.url()).toContain("/massage/");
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
});

test.describe("booking flow shell", () => {
  test("book page mounts, service preselect works via query param", async ({ page }) => {
    await page.goto("/book/?service=deep-dive");
    await expect(page.getByRole("heading", { name: /pick a date & time/i })).toBeVisible({
      timeout: 15_000,
    });
  });
});
