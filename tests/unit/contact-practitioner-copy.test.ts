import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { business } from "../../src/data/business";

/**
 * Copy-level regression guards for practitioner identity and phone contact instructions
 * (issue cranberriestudios/clients/essentialsamora#4).
 */
const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (p: string) =>
  readFileSync(root + p, "utf8").replace(/\s+/g, " ");

describe("practitioner identity and contact instructions copy", () => {
  it("business data defines practitioner as Erika D. with Florida license MA106822", () => {
    expect(business.practitioner).toBe("Erika");
    expect(business.practitionerFullName).toBe("Erika D.");
    expect(business.licenseNumber).toBe("MA106822");
  });

  it("public source files do not contain the unapproved surname Gettings", () => {
    const files = [
      "src/data/business.ts",
      "src/components/site/Footer.astro",
      "src/pages/about.astro",
      "src/pages/index.astro",
      "src/pages/book.astro",
      "src/pages/contact.astro",
      "src/pages/policies.astro",
      "src/layouts/BaseLayout.astro",
    ];

    for (const file of files) {
      const src = read(file);
      expect(src).not.toContain("Erika Gettings");
      expect(src).not.toContain("Gettings");
    }
  });

  it("Footer includes text or voicemail instruction and practitioner name", () => {
    const src = read("src/components/site/Footer.astro");
    expect(src).toContain("Please text or leave a voicemail.");
    expect(src).toContain("{business.practitionerFullName}");
    expect(src).toContain("FL License {business.licenseNumber}");
  });

  it("book page prompts to text or leave voicemail without implying live call answering", () => {
    const src = read("src/pages/book.astro");
    expect(src).toContain("Questions? Text");
    expect(src).toContain("or leave a voicemail.");
    expect(src).not.toContain("Prefer to talk? Call");
  });

  it("contact page instructs text or voicemail without live call claims", () => {
    const src = read("src/pages/contact.astro");
    expect(src).toContain("Please text or leave a voicemail.");
    expect(src).not.toContain("Call or text");
    expect(src).not.toContain("Fastest for same-day questions and scheduling help.");
  });

  it("policies and 404 pages direct to text or leave voicemail", () => {
    const policies = read("src/pages/policies.astro");
    expect(policies).toContain("Text or leave a voicemail at");

    const notFound = read("src/pages/404.astro");
    expect(notFound).toContain("Text");
    expect(notFound).toContain("or leave a voicemail.");
    expect(notFound).not.toContain("Still stuck? Call");
  });
});
