import { describe, expect, it } from "vitest";
import { deriveListingFields } from "@/lib/marktplaats/listingFields";
import type { ShopifyListingData } from "@/lib/shopify/client";

describe("Marktplaats listing fields", () => {
  function listing(sim_type?: string): ShopifyListingData {
    return {
      product: {
        product_type: "iPhone",
        title: "iPhone 17 Pro Max 256GB blauw /krasvrij /garantie",
        body_html: "<p>Originele premium iPhone.</p><p>100% batterijconditie (25x opgeladen)</p>",
      } as ShopifyListingData["product"],
      structuredFields: { model: "iPhone 16", color: "zwart", battery_percentage: "95", ...(sim_type ? { sim_type } : {}) },
      customFields: {},
      shop: { myshopifyDomain: "test.myshopify.com", primaryDomain: null },
    };
  }

  it("uses the current title and written battery details before copied fields", () => {
    expect(deriveListingFields(listing())).toEqual({
      model: "iPhone 17 Pro Max",
      color: "Blauw",
      battery_percentage: "100",
      cycle_count: "25",
      sim_type: "Fysieke SIM + eSIM",
    });
  });

  it("leaves a manual eSIM selection in place", () => {
    expect(deriveListingFields(listing("eSIM"))).not.toHaveProperty("sim_type");
  });
});
