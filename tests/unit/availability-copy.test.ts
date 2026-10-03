import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Copy-level regression guards for storefront product-availability wording
 * (issue cranberriestudios/clients/essentialsamora#3): products are online-only
 * until the operator reinstates in-person studio availability.
 */
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) =>
  readFileSync(root + p, "utf8").replace(/\s+/g, " ");

describe("storefront availability copy", () => {
  it("shop bio presents online availability only", () => {
    const src = read("src/pages/shop/index.astro");
    expect(src).toContain(
      "Made in small batches from essential oils and nature's finest. Available online only.",
    );
    expect(src).not.toContain("Available at the studio");
    expect(src).not.toContain("by arrangement");
  });

  it("product How to buy offers online checkout only, keeping Square verification", () => {
    const src = read("src/components/site/ProductPage.astro");
    expect(src).not.toContain("purchase at the studio");
    expect(src).toContain(
      "Add eligible products to your cart for online checkout.",
    );
    expect(src).toContain(
      "Final price and availability are verified through Square.",
    );
  });

  it("shipping-returns Studio pickup section makes no in-person availability claim", () => {
    const src = read("src/pages/shipping-returns.astro");
    expect(src).not.toContain("Products are available at the studio");
    expect(src).not.toContain("added to your appointment");
    // Truthful order-fulfillment mechanics remain.
    expect(src).toContain("Website orders are currently fulfilled by studio pickup.");
  });
});
