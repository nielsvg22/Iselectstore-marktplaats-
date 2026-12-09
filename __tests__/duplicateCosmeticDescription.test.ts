import { describe, expect, it } from "vitest";
import { replaceCopiedCosmeticLine } from "@/services/shopify/syncDuplicateCosmeticDescription";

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
