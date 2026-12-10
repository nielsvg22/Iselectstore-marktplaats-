import { beforeEach, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { goedgeplaatstRequest } from "@/lib/goedgeplaatst/client";
import { syncConceptTitle, syncPublishedAdCondition } from "@/lib/goedgeplaatst/service";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/goedgeplaatst/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/goedgeplaatst/client")>(),
  goedgeplaatstRequest: vi.fn(),
}));
vi.mock("@/lib/goedgeplaatst/config", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/goedgeplaatst/config")>(),
  getGoedgeplaatstConfig: () => ({ userId: 7, environment: "production", allowPublish: true }),
  isGoedgeplaatstMockMode: () => false,
}));

const copy = { id: 123, status: "active", title: "Nieuwe titel voor de kopie", created_at: "2026-12-08T22:26:00+01:00" };

beforeEach(() => {
  vi.clearAllMocks();
});

it("changes only the existing concept title and ignores identical or older updates", async () => {
  vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "42", concept_status: "concept", mock: false }]);
  vi.mocked(goedgeplaatstRequest).mockResolvedValueOnce([{
    adId: 42,
    status: "concept",
    title: "Oude titel",
    type: "supply",
    description: "Bestaande omschrijving",
    categoryId: 1737,
    price: { model: "fixed", price: 77900, retailPrice: 89900 },
    attributes: [{ portal: "marktplaats", locale: "nl_NL", attributes: [{ key: "condition", value: "used" }] }],
  }]);

  await syncConceptTitle({ ...copy, updated_at: "2026-12-08T22:28:00+01:00" });
  await syncConceptTitle({ ...copy, updated_at: "2026-12-08T22:29:00+01:00" });
  await syncConceptTitle({ ...copy, title: "Oude titel", updated_at: "2026-12-08T22:27:00+01:00" });

  expect(goedgeplaatstRequest).toHaveBeenCalledTimes(2);
  expect(goedgeplaatstRequest).toHaveBeenNthCalledWith(2, "PUT", "ads/42", expect.objectContaining({
    adId: 42,
    userId: 7,
    status: "concept",
    title: copy.title,
    description: "Bestaande omschrijving",
    price: { model: "fixed", price: 77900, retail: 89900 },
    attributes: [{ portal: "marktplaats", locale: "nl_NL", values: [{ key: "condition", value: "used" }] }],
  }));
});

it("leaves a published ad untouched", async () => {
  vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "43", concept_status: "concept", mock: false }]);
  vi.mocked(goedgeplaatstRequest).mockResolvedValueOnce([{ adId: 43, status: "active", title: "Openbare titel" }]);

  await syncConceptTitle(copy);

  expect(goedgeplaatstRequest).toHaveBeenCalledTimes(1);
  expect(goedgeplaatstRequest).toHaveBeenCalledWith("GET", "ads/?adId=43&userId=7");
});

it("keeps the existing cutoff in place", async () => {
  await syncConceptTitle({ ...copy, created_at: "2026-12-08T22:24:59+01:00" });

  expect(query).not.toHaveBeenCalled();
  expect(goedgeplaatstRequest).not.toHaveBeenCalled();
});

it("waits for activation before syncing a renamed draft", async () => {
  await syncConceptTitle({ ...copy, status: "draft" });

  expect(query).not.toHaveBeenCalled();
  expect(goedgeplaatstRequest).not.toHaveBeenCalled();
});

it("updates the condition on the same live ad and refreshes the existing portal listing", async () => {
  vi.mocked(query).mockResolvedValue([{ goedgeplaatst_ad_id: "44", concept_status: "concept", mock: false }]);
  const request = vi.mocked(goedgeplaatstRequest);
  const title = "Apple Watch Ultra 2";
  const attrs = [{ portal: "marktplaats", locale: "nl_NL", values: [
    { key: "condition", value: "Zo goed als nieuw" }, { key: "color", value: "Grijs" },
  ] }];
  request.mockResolvedValueOnce([{ adId: 44, externalAdId: 124, status: "active", type: "supply", title,
    description: "Bestaande omschrijving", price: { model: "fixed", price: 49000 }, categoryId: 2455, attributes: attrs }]);
  request.mockResolvedValueOnce([{ adId: 44, portals: [{ portal: "marktplaats", publish: { online: true } }] }]);
  request.mockResolvedValueOnce([{ categoryId: 2455, attributes: [
    { portal: "marktplaats", attributes: [{ key: "condition", values: ["Nieuw", "Zo goed als nieuw", "Gebruikt"] }] },
  ] }]);
  request.mockResolvedValueOnce({}).mockResolvedValueOnce([]);

  await syncPublishedAdCondition("124", "Gebruikt", 1);
  await syncPublishedAdCondition("124", "Gebruikt", 2);

  expect(request).toHaveBeenCalledTimes(5);
  expect(request).toHaveBeenNthCalledWith(4, "PUT", "ads/44", expect.objectContaining({
    title, description: "Bestaande omschrijving", status: "active",
    attributes: [{ portal: "marktplaats", locale: "nl_NL", values: [
      { key: "color", value: "Grijs" }, { key: "condition", value: "Gebruikt" },
    ] }],
  }));
  expect(request).toHaveBeenNthCalledWith(5, "PUT", "publish/", { userId: 7, adId: 44, portal: "marktplaats" });
});
