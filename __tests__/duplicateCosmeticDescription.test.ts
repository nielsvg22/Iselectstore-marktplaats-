import { describe, expect, it } from "vitest";
import { replaceCopiedCosmeticLine, syncCopiedBattery } from "@/services/shopify/syncDuplicateCosmeticDescription";

const before = "<ul><li>Originele iPhone</li><li>98% batterijcapaciteit</li><li>Zeer nette staat, enkele minuscule krasjes op het scherm</li><li>12 maanden garantie</li></ul>";
const original = "iPhone 16 Pro Max 256GB goud /zeer net /100% batt /garantie";
const updated = "iPhone 16 Pro Max 256GB goud /krasvrij /98% batt /garantie (Kopie)";

describe("cosmetic bullets on Shopify copies", () => {
  it("replaces the full copied bullet and leaves the other bullets intact", () => {
    const expected = before.replace("Zeer nette staat, enkele minuscule krasjes op het scherm", "Krasvrij");
    expect(replaceCopiedCosmeticLine(updated, before, original, before)).toBe(expected);
    expect(replaceCopiedCosmeticLine(updated, expected, original, before)).toBe(expected);
  });

  it("keeps a manually edited bullet and ignores unrelated title changes", () => {
    const edited = before.replace("minuscule krasjes", "gebruikssporen");
    expect(replaceCopiedCosmeticLine(updated, edited, original, before)).toBe(edited);
    expect(replaceCopiedCosmeticLine(original.replace("100%", "98%"), before, original, before)).toBe(before);
  });

  it("preserves the label when an explicit cosmetic field is used", () => {
    const labelled = before.replace("Zeer nette staat", "<strong>Cosmetische staat:</strong> Zeer nette staat");
    expect(replaceCopiedCosmeticLine(updated, labelled, original, labelled)).toContain("<li>Cosmetische staat: Krasvrij</li>");
  });
});

describe("battery on Shopify copies", () => {
  const battery = "<ul><li>Originele iPhone</li><li><b>100%</b> batterijconditie (25x opgeladen)</li></ul>";
  const source = { title: original, descriptionHtml: battery };
  const expected = battery.replace("100%", "98%");

  it("uses the first edited title to update an inherited percentage", () => {
    expect(syncCopiedBattery(updated, battery, source, false)).toEqual({
      title: updated, description: expected, resolved: true,
    });
  });

  it("uses a subsequent description edit to update the title, even back to the original percentage", () => {
    expect(syncCopiedBattery(updated, battery, source, true)).toEqual({
      title: updated.replace("98%", "100%"), description: battery, resolved: true,
    });
  });

  it("prefers an explicitly modified description when both fields differ", () => {
    const edited = battery.replace("100%", "97%");
    expect(syncCopiedBattery(updated, edited, source, false)).toEqual({
      title: updated.replace("98%", "97%"), description: edited, resolved: true,
    });
  });

  it("adds a battery clause when a copy has a percentage in the description only", () => {
    const title = "iPhone 16 Pro Max 256GB goud (Kopie)";
    expect(syncCopiedBattery(title, battery, source, false).title)
      .toBe("iPhone 16 Pro Max 256GB goud /100% batt (Kopie)");
  });
});
