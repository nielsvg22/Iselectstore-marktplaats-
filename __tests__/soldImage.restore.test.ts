import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteProductImage, getProduct, setImagePosition } from "@/lib/shopify/client";
import { cancelSoldImageRestore, claimForRestore, getSoldImageState, markRestored } from "@/lib/soldImage/stateService";
import { processProductNow } from "@/lib/soldImage/soldImageService";
import type { SoldImageState } from "@/lib/soldImage/types";

vi.mock("@/lib/shopify/client", () => ({
  deleteProductImage: vi.fn(),
  getProduct: vi.fn(),
  setImagePosition: vi.fn(),
}));
vi.mock("@/lib/soldImage/stateService", () => ({
  cancelSoldImageRestore: vi.fn(),
  claimForRestore: vi.fn(),
  getSoldImageState: vi.fn(),
  markRestored: vi.fn(),
  deferSoldImageRestore: vi.fn(),
}));
vi.mock("@/lib/goedgeplaatst/autoSync", () => ({ syncSoldImageToMarktplaats: vi.fn() }));
vi.mock("@/lib/logging", () => ({ logSync: vi.fn() }));

const photoUrl = "https://cdn.shopify.com/wm-10.jpg";

describe("restoring the cover after restocking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSoldImageState).mockResolvedValue({
      shopifyProductId: "123", status: "restoring", originalImageId: "10", soldImageId: "11",
    } as SoldImageState);
    vi.mocked(claimForRestore).mockResolvedValue(true);
  });

  function productWithStock(quantity: number) {
    return {
      variants: [{ inventory_quantity: quantity, inventory_management: "shopify" }],
      images: [
        { id: 11, position: 1, src: "https://cdn.shopify.com/verkocht-10.jpg" },
        { id: 12, position: 2, src: photoUrl },
      ],
    } as Awaited<ReturnType<typeof getProduct>>;
  }

  it("uses the watermarked original and removes only the generated sticker", async () => {
    vi.mocked(getProduct).mockResolvedValue(productWithStock(1));
    await processProductNow("123");
    expect(setImagePosition).toHaveBeenCalledWith("123", 12, 1);
    expect(deleteProductImage).toHaveBeenCalledTimes(1);
    expect(deleteProductImage).toHaveBeenCalledWith("123", 11);
    expect(markRestored).toHaveBeenCalledWith("123", photoUrl);
  });

  it("keeps the sticker if the product sells out before recovery runs", async () => {
    vi.mocked(getProduct).mockResolvedValue(productWithStock(0));
    await processProductNow("123");
    expect(cancelSoldImageRestore).toHaveBeenCalledWith("123");
    expect(deleteProductImage).not.toHaveBeenCalled();
  });
});
