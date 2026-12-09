import { beforeEach, describe, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { goedgeplaatstRequest } from "@/lib/goedgeplaatst/client";
import { syncOnlineMarktplaatsCover } from "@/lib/goedgeplaatst/service";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/goedgeplaatst/client", () => ({ goedgeplaatstRequest: vi.fn() }));
vi.mock("@/lib/goedgeplaatst/config", () => ({
  getGoedgeplaatstConfig: () => ({ userId: 7, environment: "production" }),
}));

const request = vi.mocked(goedgeplaatstRequest);
const cover = "https://cdn.shopify.com/verkocht.jpg";

describe("sold sticker on an existing Marktplaats ad", () => {
  beforeEach(() => {
    request.mockReset();
    vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "42", mock: false }]);
  });

  it("only replaces the cover and refreshes the same online ad", async () => {
    request.mockResolvedValueOnce([{ adId: 42, portals: [{ portal: "marktplaats", publish: { online: true } }] }]);
    request.mockResolvedValueOnce([{ adId: 42, externalAdId: 123, images: [
      { counter: 1, image: { s3: "old-cover" } },
      { counter: 2, image: { s3: "detail" } },
    ] }]);
    request.mockResolvedValueOnce({ images: [{}, {}] });
    request.mockResolvedValueOnce([]);

    await syncOnlineMarktplaatsCover("123", cover);

    expect(request).toHaveBeenNthCalledWith(3, "POST", "images/", {
      adId: 42,
      images: [{ counter: 0, image: { url: cover } }, { counter: 1, image: { url: "detail" } }],
    });
    expect(request).toHaveBeenNthCalledWith(4, "PUT", "publish/", { userId: 7, adId: 42, portal: "marktplaats" });
  });

  it("does not publish an offline ad", async () => {
    request.mockResolvedValueOnce([{ adId: 42, portals: [{ portal: "marktplaats", publish: { online: false } }] }]);
    await syncOnlineMarktplaatsCover("123", cover);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
