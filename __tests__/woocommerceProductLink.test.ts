import { describe, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { isLinkedWoocommerceProduct } from "@/lib/woocommerce/productLink";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));

describe("WooCommerce ownership", () => {
  it("uses the Shopify product ID to distinguish an original from its duplicate", async () => {
    const db = vi.mocked(query);
    db.mockResolvedValueOnce([{}]).mockResolvedValueOnce([]);
    expect(await isLinkedWoocommerceProduct("100")).toBe(true);
    expect(await isLinkedWoocommerceProduct("101")).toBe(false);
    expect(db.mock.calls.map((call) => call[1])).toEqual([["100"], ["101"]]);
  });
});
