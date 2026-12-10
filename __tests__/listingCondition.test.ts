import { describe, expect, it } from "vitest";
import { resolveListingCondition } from "../lib/marktplaats/conditionMap";

describe("condition from Shopify listing text", () => {
  it.each([
    ["nieuw", "Nieuw"],
    ["Ongebruikt", "Nieuw"],
    ["Krasvrij", "Zo goed als nieuw"],
    ["Krasvrij scherm", "Zo goed als nieuw"],
    ["Krasvrij glas", "Zo goed als nieuw"],
    ["Licht gebruikt", "Zo goed als nieuw"],
    ["Zichtbaar gebruikt", "Gebruikt"],
  ])("maps %s from the title above the stored field", (status, expected) => {
    expect(resolveListingCondition(`Apple Watch Ultra 2 /${status} /garantie`, "", "Nette staat")).toBe(expected);
  });

  it("uses explicit condition in the description ahead of title and metafield", () => {
    expect(resolveListingCondition("Apple Watch /krasvrij scherm", "• Conditie: zichtbaar gebruikt, sporen op de behuizing.", "Als nieuw")).toBe("Gebruikt");
  });

  it("ignores general copy and negation", () => {
    expect(resolveListingCondition("Apple Watch /niet krasvrij", "Inclusief een nieuwe oplader.", "")).toBeNull();
  });

  it("keeps a recognized Shopify condition as fallback", () => {
    expect(resolveListingCondition("Apple Watch Ultra 2", "", "Nette staat")).toBe("Gebruikt");
  });
});
