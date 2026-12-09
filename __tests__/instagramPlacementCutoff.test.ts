import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { buildProductPreview } from "@/lib/marktplaats/orchestrator";
import { postToInstagram } from "@/lib/instagram/service";
import { autoPostProductToInstagram } from "@/lib/instagram/autoSync";
import type { ProductPreview } from "@/lib/marktplaats/orchestrator";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/logging", () => ({ logSync: vi.fn() }));
vi.mock("@/lib/marktplaats/orchestrator", () => ({ buildProductPreview: vi.fn() }));
vi.mock("@/lib/instagram/captionBuilder", () => ({ buildInstagramCaption: () => "Caption" }));
vi.mock("@/lib/instagram/config", () => ({ getInstagramConfig: () => ({ environment: "production" }) }));
vi.mock("@/lib/instagram/service", () => ({ postToInstagram: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("INSTAGRAM_AUTO_POST_ENABLED", "true");
  vi.stubEnv("INSTAGRAM_POST_DELAY_SECONDS", "0");
  vi.mocked(query).mockResolvedValue([{ id: 1 }]);
});

afterEach(() => vi.unstubAllEnvs());

function preview(createdAt: string | null, status = "active") {
  return {
    shopifyCreatedAt: createdAt,
    shopifyStatus: status,
    imageUrls: ["https://example.com/image.jpg"],
    validation: { publishable: true },
  } as ProductPreview;
}

it("ignores an older webhook before reserving a post", async () => {
  await autoPostProductToInstagram("123", "2026-12-08T22:24:59+01:00");

  expect(query).not.toHaveBeenCalled();
  expect(postToInstagram).not.toHaveBeenCalled();
});

it.each([
  ["2026-12-08T21:24:59Z", "active"],
  [null, "active"],
  ["2026-12-08T21:25:00Z", "draft"],
])("releases the claim without posting when Shopify returns %s / %s", async (createdAt, status) => {
  vi.mocked(buildProductPreview).mockResolvedValueOnce(preview(createdAt, status));

  await autoPostProductToInstagram("123");

  expect(postToInstagram).not.toHaveBeenCalled();
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining("DELETE FROM instagram_post"), ["123"]);
});

it("posts an active product created exactly at the cutoff", async () => {
  vi.mocked(buildProductPreview).mockResolvedValueOnce(preview("2026-12-08T21:25:00Z"));
  vi.mocked(postToInstagram).mockResolvedValueOnce({ mediaId: "456", mock: false });

  await autoPostProductToInstagram("123", "2026-12-08T21:25:00Z");

  expect(postToInstagram).toHaveBeenCalledOnce();
});
