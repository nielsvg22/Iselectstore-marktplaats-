import { describe, expect, it, vi } from "vitest";
import { getProduct, getProductDescriptionByHandle, setProductMetafields, updateProduct, type ShopifyListingData } from "@/lib/shopify/client";
import { duplicateDescriptionBaseline, syncDuplicateProductDescription } from "@/services/shopify/syncDuplicateCosmeticDescription";

vi.mock("@/lib/shopify/client", () => ({
  getProduct: vi.fn(),
  getProductDescriptionByHandle: vi.fn(),
  setProductMetafields: vi.fn(),
  updateProduct: vi.fn(),
}));

describe("Shopify copy with a missing source handle", () => {
  it("records the inherited lines before edits and applies a later title change", async () => {
    const title = "iPhone 16 Pro 256GB zwart /zeer net /96% batt /garantie";
    const description = "<ul><li>Originele iPhone</li><li>96% batterijcapaciteit&nbsp;</li><li>Zeer nette staat, enkele minimale krasjes op het scherm</li><li>Incl. 12 maanden garantie en oplaadkabel</li></ul>";
    const product = { id: 123, handle: "stale-source-kopie", title, body_html: description } as ShopifyListingData["product"];
    const listing = { product, structuredFields: {} } as ShopifyListingData;
    vi.mocked(getProductDescriptionByHandle).mockResolvedValue(null);
    vi.mocked(getProduct).mockImplementation(async () => ({ ...product }));

    await syncDuplicateProductDescription(listing);
    expect(updateProduct).not.toHaveBeenCalled();
    const baseline = JSON.stringify(duplicateDescriptionBaseline("123", title, description));
    expect(setProductMetafields).toHaveBeenLastCalledWith("123", [expect.objectContaining({ value: baseline })]);

    listing.structuredFields.duplicate_description_baseline = baseline;
    product.title = "iPhone 16 Pro 256GB zwart /krasvrij /70% batt /garantie (Kopie)";
    await syncDuplicateProductDescription(listing);
    expect(updateProduct).toHaveBeenCalledWith("123", {
      body_html: "<ul><li>Originele iPhone</li><li>70% batterijcapaciteit&nbsp;</li><li>Krasvrij</li><li>Incl. 12 maanden garantie en oplaadkabel</li></ul>",
    });
    expect(getProductDescriptionByHandle).toHaveBeenCalledTimes(1);
  });
  it("uses the title already edited while creating a copy with the inherited legacy description", async () => {
    vi.clearAllMocks();
    const product = {
      id: 456,
      handle: "unresolvable-source-kopie",
      title: "iPhone 16 Pro 256GB zwart /krasvrij /70% batt /garantie (Kopie)",
      body_html: "<ul><li>96% batterijcapaciteit</li><li>Zeer nette staat, enkele minimale krasjes</li></ul>",
    } as ShopifyListingData["product"];
    vi.mocked(getProductDescriptionByHandle).mockResolvedValue(null);
    vi.mocked(getProduct).mockImplementation(async () => ({ ...product }));

    await syncDuplicateProductDescription({ product, structuredFields: {} } as ShopifyListingData);

    expect(updateProduct).toHaveBeenCalledWith("456", {
      body_html: "<ul><li>70% batterijcapaciteit</li><li>Krasvrij</li></ul>",
    });
  });

});
