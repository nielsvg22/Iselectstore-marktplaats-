import { describe, expect, it, vi } from "vitest";
import { addProductImage, deleteProductImage, getProduct, setImagePosition, type ShopifyProduct } from "@/lib/shopify/client";
import { watermarkProductImages } from "@/lib/watermark/watermarkService";

vi.mock("@/lib/shopify/client", () => ({
  addProductImage: vi.fn(),
  deleteProductImage: vi.fn(),
  getProduct: vi.fn(),
  setImagePosition: vi.fn(),
}));
vi.mock("@/lib/watermark/overlay", () => ({ applyWatermark: vi.fn() }));
vi.mock("@/lib/watermark/stateService", () => ({
  getWatermarkedImageIds: vi.fn(() => new Set()),
  claimImageForWatermarking: vi.fn(() => true),
  markWatermarked: vi.fn(),
  markWatermarkError: vi.fn(),
}));
vi.mock("@/lib/logging", () => ({ logSync: vi.fn() }));

describe("watermark retries", () => {
  it("reuses the upload that a previous attempt left next to the original", async () => {
    const original = { id: 21, position: 2, src: "https://cdn.shopify.com/original.jpg" };
    const saved = { id: 22, position: 3, src: "https://cdn.shopify.com/wm-21_previous.jpg?v=1" };
    const webhookProduct = { images: [original] } as ShopifyProduct;
    vi.mocked(getProduct).mockResolvedValue({ ...webhookProduct, images: [original, saved] });

    expect(await watermarkProductImages("123", webhookProduct)).toEqual({ processed: 1, skipped: 0, errors: 0 });
    expect(addProductImage).not.toHaveBeenCalled();
    expect(setImagePosition).toHaveBeenCalledWith("123", 22, 2);
    expect(deleteProductImage).toHaveBeenCalledWith("123", 21);
  });
});
