import { describe, it, expect } from "vitest";
import { PRODUCT_TEMPLATES } from "@/lib/templates/registry";
import { generateMarktplaatsDescription, readDescriptionNumbers } from "@/lib/marktplaats/descriptionGenerator";

describe("Marktplaats description generator", () => {
  it("omits generated specifications and preserves cosmetic notes and accessories", () => {
    const template = PRODUCT_TEMPLATES.MacBook;
    const data = {
      ram_gb: "18",
      storage_gb: "512",
      color: "Space Black",
      battery_percentage: "94",
      warranty_months: "12",
      cycle_count: "87",
      cosmetic_notes: "Lichte gebruikssporen aan de onderzijde.",
      accessories: "Originele oplader.",
    };

    const desc = generateMarktplaatsDescription(template, data, "MacBook Pro 14\" M3 Pro 18GB 512GB", null);

    expect(desc).not.toContain("Specificaties:");
    expect(desc).not.toContain("Batterijconditie: 94%");
    expect(desc).not.toContain("Garantie: 12 maanden");
    expect(desc).not.toContain("Cycli: 87");
    expect(desc).toContain("Lichte gebruikssporen aan de onderzijde.");
    expect(desc).toContain("Originele oplader.");
    expect(desc).toContain("Alle foto's zijn van het daadwerkelijke apparaat.");
  });

  it("puts the fixed-price sentence as the very first line", () => {
    const template = PRODUCT_TEMPLATES.MacBook;
    const desc = generateMarktplaatsDescription(template, { storage_gb: "512" }, "MacBook Pro 512GB", null);
    expect(desc.split("\n")[0]).toBe("<b>Vaste prijs!</b> Lager bieden heeft geen zin.");
    // Niet dubbel in de footer verderop:
    expect(desc.match(/Lager bieden heeft geen zin\./g)?.length).toBe(1);
  });

  it("never repeats the Shopify title in the description (it goes stale when the title later changes, never re-synced)", () => {
    const template = PRODUCT_TEMPLATES.MacBook;
    const desc = generateMarktplaatsDescription(template, { storage_gb: "512" }, "MacBook Pro 14\" M3 Pro 512GB uniek", null);
    expect(desc).not.toContain("MacBook Pro 14\" M3 Pro 512GB uniek");
  });

  it("omits a correction notice and its empty heading", () => {
    const desc = generateMarktplaatsDescription(PRODUCT_TEMPLATES.iPad, { cosmetic_notes: "LET OP — controleer: Model was 'MacBook Neo' — gecorrigeerd naar geldige optie 'MacBook'." }, "iPad", null);
    expect(desc).not.toContain("LET OP");
    expect(desc).not.toContain("Uiterlijke staat:");
    expect(desc).not.toContain("Cosmetische highlight");
    expect(desc).not.toContain("Zeer nette staat");
  });

  it("uses the custom description verbatim when set", () => {
    const template = PRODUCT_TEMPLATES.iPhone;
    const desc = generateMarktplaatsDescription(template, {}, "iPhone 15 Pro", null, "Mijn eigen beschrijving");
    expect(desc).toBe("Mijn eigen beschrijving");
  });

  it("never blindly copies the raw Shopify HTML body without stripping unsupported tags", () => {
    const template = PRODUCT_TEMPLATES.iPhone;
    const desc = generateMarktplaatsDescription(template, {}, "iPhone 15 Pro", "<p>Some <b>html</b></p>");
    expect(desc).not.toContain("<p>");
    // <b> is kept deliberately — GoedGeplaatst's own API supports it for bold text.
    expect(desc).toContain("Some <b>html</b>");
  });

  it("converts a Shopify <ul><li> list into bulleted lines", () => {
    const template = PRODUCT_TEMPLATES.iPhone;
    const desc = generateMarktplaatsDescription(template, {}, "iPhone 15 Pro", "<ul><li>Eerste punt</li><li>Tweede punt</li></ul>");
    expect(desc).toContain("• Eerste punt");
    expect(desc).toContain("• Tweede punt");
    expect(desc).not.toContain("<li>");
  });
  it("uses the Shopify description once and reads its numbers for listing attributes", () => {
    const body = "<ul><li>Dit exemplaar: Originele iPad Air.</li><li>Batterij: 100% batterijconditie (25× opgeladen)</li><li>Cosmetische staat: krasjes rechtsonder.</li><li>Garantie en inclusief: 12 maanden garantie, inclusief doos</li></ul>";
    const desc = generateMarktplaatsDescription(PRODUCT_TEMPLATES.iPad, {
      cosmetic_notes: "Oude cosmetische tekst", accessories: "Oude accessoires",
    }, "iPad Air", body, "Oude advertentietekst");
    expect(desc).toContain("• Cosmetische staat: krasjes rechtsonder.");
    expect(desc).not.toContain("Oude ");
    expect(readDescriptionNumbers(body)).toEqual({ battery_percentage: "100", cycle_count: "25", warranty_months: "12" });
  });

  it("does not interpret other percentages or a warranty without a duration", () => {
    expect(readDescriptionNumbers("<p>100% origineel. Met garantie.</p>")).toEqual({});
  });

});
