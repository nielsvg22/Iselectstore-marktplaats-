import { describe, it, expect } from "vitest";
import { generateMarktplaatsDescription } from "@/lib/marktplaats/descriptionGenerator";

describe("Marktplaats description generator", () => {
  it("skips empty fields and includes filled ones (MacBook example from spec)", () => {
    const data = {
      ram_gb: "18",
      storage_gb: "512",
      color: "Space Black",
      battery_percentage: "94",
      warranty_months: "12",
      cycle_count: "87",
      cosmetic_notes: "Lichte gebruikssporen aan de onderzijde.",
      accessories: "Originele oplader",
    };

    const desc = generateMarktplaatsDescription(data, null);

    expect(desc).toContain("94% batterijconditie");
    expect(desc).toContain("Inclusief 12 maanden garantie, Originele oplader");
    expect(desc).toContain("87 keer opgeladen");
    expect(desc).toContain("Lichte gebruikssporen aan de onderzijde.");
    expect(desc).toContain("Originele oplader");
    expect(desc).toContain("Alle foto's zijn van het daadwerkelijke apparaat.");
  });

  it("puts the fixed-price sentence as the very first line, before even the title", () => {
    const desc = generateMarktplaatsDescription({ storage_gb: "512" }, null);
    expect(desc.split("\n")[0]).toBe("<b>Vaste prijs!</b> Lager bieden heeft geen zin.");
    // Niet dubbel in de footer verderop:
    expect(desc.match(/Lager bieden heeft geen zin\./g)?.length).toBe(1);
  });

  it("shows a cosmetic highlight without the internal field label", () => {
    const desc = generateMarktplaatsDescription({ cosmetic_highlight: "Krasvrij", condition: "Zeer nette staat" }, null);
    expect(desc.split("\n")).toContain("• Krasvrij");
    expect(desc).not.toContain("Cosmetische highlight");
    expect(desc).not.toContain("Zeer nette staat");
  });

  it("combines the authored device details with structured data without repeating them", () => {
    const desc = generateMarktplaatsDescription(
      { battery_percentage: "95", cycle_count: "87", cosmetic_highlight: "Krasvrij scherm", warranty_months: "6" },
      "<ul><li>Originele iPad, batterij origineel vervangen.</li><li>100% batterijconditie (25x opgeladen)</li><li>Een deukje op de achterkant</li><li>Incl. 12 maanden garantie, doos en kabel</li></ul>",
    );
    expect(desc.split("\n").slice(2, 6)).toEqual([
      "• Originele iPad, batterij origineel vervangen.",
      "• 100% batterijconditie — 25 keer opgeladen",
      "• Krasvrij scherm — Een deukje op de achterkant",
      "• Inclusief 12 maanden garantie, doos en kabel",
    ]);
    expect(desc).not.toContain("95%");
    expect(desc).not.toContain("87 keer");
  });

  it("uses the custom description verbatim when set", () => {
    const desc = generateMarktplaatsDescription({}, null, "Mijn eigen beschrijving");
    expect(desc).toBe("Mijn eigen beschrijving");
  });

  it("never blindly copies the raw Shopify HTML body without stripping unsupported tags", () => {
    const desc = generateMarktplaatsDescription({}, "<p>Some <b>html</b></p>");
    expect(desc).not.toContain("<p>");
    // <b> is kept deliberately — GoedGeplaatst's own API supports it for bold text.
    expect(desc).toContain("Some <b>html</b>");
  });

  it("converts a Shopify <ul><li> list into bulleted lines", () => {
    const desc = generateMarktplaatsDescription({}, "<ul><li>Eerste punt</li><li>Tweede punt</li></ul>");
    expect(desc).toContain("• Eerste punt");
    expect(desc).toContain("• Tweede punt");
    expect(desc).not.toContain("<li>");
  });
});
