import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shopifyGraphQL, type ShopifyListingData } from "@/lib/shopify/client";
import { autoPublishOnlineStore } from "@/services/shopify/autoPublishOnlineStore";

vi.mock("@/lib/shopify/client", () => ({ shopifyGraphQL: vi.fn() }));

const graphql = vi.mocked(shopifyGraphQL);
const onlineStore = "gid://shopify/Publication/1";

function listing(status = "active", created_at = "2026-12-09T12:00:00Z"): ShopifyListingData {
  return {
    product: { id: 123, status, created_at } as ShopifyListingData["product"],
    customFields: {},
    structuredFields: {},
    shop: { myshopifyDomain: "test.myshopify.com", primaryDomain: null },
  };
}

beforeEach(() => {
  graphql.mockReset();
  vi.stubEnv("SHOPIFY_ONLINE_STORE_AUTO_PUBLISH_FROM", "2026-12-09T11:00:00Z");
});
afterEach(() => vi.unstubAllEnvs());

describe("Online Store activation", () => {
  it("ignores drafts, pre-existing products and previously processed products", async () => {
    await autoPublishOnlineStore(listing("draft"));
    await autoPublishOnlineStore(listing("active", "2026-12-09T10:00:00Z"));
    await autoPublishOnlineStore({ ...listing(), structuredFields: { online_store_activation_processed: "gid://shopify/Product/123" } });
    expect(graphql).not.toHaveBeenCalled();
  });

  it("publishes only to Online Store and records a successful first activation", async () => {
    graphql.mockResolvedValueOnce({ publications: { nodes: [
      { id: onlineStore, name: "Online Store" },
      { id: "gid://shopify/Publication/2", name: "Point of Sale" },
    ] } });
    graphql.mockResolvedValueOnce({ product: { status: "ACTIVE", publishedOnPublication: false, metafield: { value: "gid://shopify/Product/99" } } });
    graphql.mockResolvedValueOnce({ publishablePublish: { userErrors: [] } });
    graphql.mockResolvedValueOnce({ metafieldsSet: { userErrors: [] } });

    await autoPublishOnlineStore(listing());

    expect(graphql).toHaveBeenNthCalledWith(3, expect.stringContaining("publishablePublish"), {
      id: "gid://shopify/Product/123",
      input: [{ publicationId: onlineStore }],
    });
    expect(graphql).toHaveBeenNthCalledWith(4, expect.stringContaining("metafieldsSet"), {
      metafields: [expect.objectContaining({ key: "online_store_activation_processed", value: "gid://shopify/Product/123" })],
    });
  });
});
