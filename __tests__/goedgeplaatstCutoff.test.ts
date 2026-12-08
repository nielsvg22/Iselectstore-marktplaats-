import { beforeEach, describe, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { createConceptAd } from "@/lib/goedgeplaatst/service";
import type { ProductPreview } from "@/lib/marktplaats/orchestrator";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));

function createShopifyAd(shopifyCreatedAt: string | null, force = false, shopifyStatus = "active") {
  return createConceptAd({
    linkKey: "shopify:123",
    shopifyProductId: "123",
    categoryId: 1,
    preview: { shopifyCreatedAt, shopifyStatus } as ProductPreview,
    force,
  });
}

describe("GoedGeplaatst Shopify creation cutoff", () => {
  beforeEach(() => {
    vi.mocked(query).mockReset();
  });

  it.each(["draft", "archived"])("blocks Shopify status %s even when forced", async (status) => {
    await expect(createShopifyAd("2026-12-08T22:25:01+01:00", true, status)).rejects.toThrow("Actief");
    expect(query).not.toHaveBeenCalled();
  });

  it("blocks an older product even when forced", async () => {
    await expect(createShopifyAd("2026-12-08T22:24:59+01:00", true)).rejects.toThrow("22:25");
    expect(query).not.toHaveBeenCalled();
  });

  it("blocks products without a verifiable creation time", async () => {
    await expect(createShopifyAd(null)).rejects.toThrow("aanmaaktijd");
    expect(query).not.toHaveBeenCalled();
  });

  it.each(["2026-12-08T21:25:00Z", "2026-12-08T21:25:01Z"])(
    "allows the normal creation flow at or after the cutoff (%s)",
    async (createdAt) => {
      vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "42", concept_status: "concept", mock: true }]);
      await expect(createShopifyAd(createdAt)).resolves.toMatchObject({ reused: true, adId: 42 });
    }
  );
});
