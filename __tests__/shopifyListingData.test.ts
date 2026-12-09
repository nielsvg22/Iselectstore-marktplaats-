import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { finalizeCopiedProductUrl, getShopifyListingData } from "../lib/shopify/client";

vi.mock("../lib/shopify/tokenService", () => ({
  getShopifyAccessToken: vi.fn().mockResolvedValue("test-token"),
}));

const fetchMock = vi.fn();

function page<T>(nodes: T[], endCursor: string | null = null) {
  return { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } };
}

function productResponse() {
  return {
    shop: { myshopifyDomain: "test.myshopify.com", primaryDomain: { host: "example.com" } },
    product: {
      legacyResourceId: "123",
      title: "Test iPad",
      createdAt: "2026-12-08T22:25:00Z",
      descriptionHtml: "<p>Test</p>",
      productType: "iPad",
      vendor: "Apple",
      handle: "test-ipad",
      onlineStoreUrl: "https://example.com/products/test-ipad",
      status: "ACTIVE",
      tags: ["used", "tablet"],
      seo: { title: null, description: null },
      images: page([{ id: "gid://shopify/ProductImage/20", url: "https://example.com/first.jpg" }]),
      variants: page([{
        legacyResourceId: "456",
        price: "299.00",
        compareAtPrice: null,
        inventoryQuantity: 1,
        barcode: "1234567890123",
        inventoryItem: { legacyResourceId: "789", tracked: true },
      }]),
      structured: page([{ key: "storage_gb", value: "128" }, { key: "model", value: "iPad" }]),
      custom: page([{ key: "storage_gb", value: "256" }]),
    },
  };
}

function response(data: unknown) {
  return new Response(JSON.stringify({ data }));
}

beforeEach(() => {
  vi.stubEnv("SHOPIFY_STORE_DOMAIN", "test.myshopify.com");
  vi.stubEnv("SHOPIFY_API_VERSION", "2024-10");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Shopify listing data", () => {
  it("uses one GraphQL call and preserves Shopify IDs, stock, barcode and metafield precedence", async () => {
    fetchMock.mockResolvedValueOnce(response(productResponse()));

    const listing = await getShopifyListingData("123");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://test.myshopify.com/admin/api/2024-10/graphql.json");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).variables).toEqual({ id: "gid://shopify/Product/123" });
    expect(listing.structuredFields).toEqual({ storage_gb: "256", model: "iPad" });
    expect(listing.customFields).toEqual({ storage_gb: "256" });
    expect(listing.product).toMatchObject({
      id: 123,
      status: "active",
      online_store_url: "https://example.com/products/test-ipad",
      created_at: "2026-12-08T22:25:00Z",
      images: [{ id: 20, position: 1 }],
      variants: [{
        id: 456,
        inventory_item_id: 789,
        inventory_management: "shopify",
        inventory_quantity: 1,
        barcode: "1234567890123",
      }],
    });
  });

  it("removes internal condition warnings while keeping genuine cosmetic notes", async () => {
    const data = productResponse();
    const warning = "LET OP — controleer: Conditie was 'zeer net' (ongeldig) — gecorrigeerd naar 'Zeer nette staat' op basis van titel.";
    data.product.custom.nodes.push({ key: "cosmetic_notes", value: warning + "\nKlein krasje op de rand." });
    fetchMock.mockResolvedValueOnce(response(data));

    const listing = await getShopifyListingData("123");

    expect(listing.structuredFields.cosmetic_notes).toBe("Klein krasje op de rand.");
  });

  it("fetches only the paginated connection and preserves image order", async () => {
    const first = productResponse();
    first.product.images.pageInfo = { hasNextPage: true, endCursor: "image-cursor" };
    fetchMock.mockResolvedValueOnce(response(first)).mockResolvedValueOnce(response({
      product: { images: page([{ id: "gid://shopify/ProductImage/21", url: "https://example.com/second.jpg" }]) },
    }));

    const listing = await getShopifyListingData("gid://shopify/Product/123");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondQuery = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(secondQuery.variables).toEqual({ id: "gid://shopify/Product/123", after: "image-cursor" });
    expect(secondQuery.query).toContain("images(");
    expect(secondQuery.query).not.toContain("variants(");
    expect(listing.product.images.map(({ id, position }) => [id, position])).toEqual([[20, 1], [21, 2]]);
  });
});

describe("Shopify URL for a duplicated listing", () => {
  it("uses the current name and requests a permanent redirect", async () => {
    const title = "MacBook Air M4 16GB 256GB blauw /krasvrij";
    const previous = "https://example.com/products/macbook-starlight-kopie";
    const next = "https://example.com/products/macbook-air-m4-16gb-256gb-blauw";
    fetchMock.mockResolvedValueOnce(response({
      product: { title, handle: "macbook-starlight-kopie", onlineStoreUrl: previous }, target: null,
    }));
    fetchMock.mockResolvedValueOnce(response({
      productUpdate: { product: { onlineStoreUrl: next }, userErrors: [] },
    }));

    expect(await finalizeCopiedProductUrl("123", title, previous)).toBe(next);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).variables.product).toEqual({
      id: "gid://shopify/Product/123", handle: "macbook-air-m4-16gb-256gb-blauw", redirectNewHandle: true,
    });
  });
});
