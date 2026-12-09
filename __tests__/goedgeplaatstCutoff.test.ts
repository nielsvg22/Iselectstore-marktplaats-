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

  it("blocks an older product that has no existing ad yet, even when forced", async () => {
    vi.mocked(query).mockResolvedValue([]);
    await expect(createShopifyAd("2026-12-08T22:24:59+01:00", true)).rejects.toThrow("22:25");
  });

  it("blocks products without a verifiable creation time (no existing ad)", async () => {
    vi.mocked(query).mockResolvedValue([]);
    await expect(createShopifyAd(null)).rejects.toThrow("aanmaaktijd");
  });

  it.each(["2026-12-08T21:25:00Z", "2026-12-08T21:25:01Z"])(
    "allows the normal creation flow at or after the cutoff (%s)",
    async (createdAt) => {
      vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "42", concept_status: "concept", mock: true }]);
      await expect(createShopifyAd(createdAt)).resolves.toMatchObject({ reused: true, adId: 42 });
    }
  );

  it("does not block on the cutoff when forcing a resync of an already-published ad on an older product", async () => {
    // The whole point of this fix: updating an ad that's already live
    // (e.g. pushing the "sold" sticker photo) must not be blocked by the
    // cutoff just because the underlying product predates it. Whatever
    // happens further down this call (no network/category mocking here),
    // it must not be THIS error.
    vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "42", concept_status: "concept", mock: true }]);
    let caught: unknown;
    try {
      await createShopifyAd("2026-12-08T22:24:59+01:00", true);
    } catch (err) {
      caught = err;
    }
    expect(caught instanceof Error ? caught.message : "").not.toContain("22:25");
  });
});
