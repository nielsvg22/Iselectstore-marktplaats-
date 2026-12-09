import { afterEach, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { runCleanup } from "@/services/catalog/lifecycleService";
import { unpublishFromOnlineStore } from "@/services/shopify/publications";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/services/shopify/publications", () => ({ unpublishFromOnlineStore: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it("keeps sold product pages publicly reachable by default", async () => {
  vi.stubEnv("CATALOG_AUTO_UNPUBLISH_ENABLED", undefined);

  await expect(runCleanup()).resolves.toMatchObject({ skipped: true, unpublished: 0 });
  expect(query).not.toHaveBeenCalled();
  expect(unpublishFromOnlineStore).not.toHaveBeenCalled();
});
