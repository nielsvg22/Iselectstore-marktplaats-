import { afterEach, describe, expect, it, vi } from "vitest";
import { query } from "@/lib/db";
import { enqueuePaidPostnlOrder, processNextAutomaticPostnlOrder } from "@/lib/postnl/autoQueue";
import { createShipmentForOrder } from "@/lib/postnl/shipment";
import { getPostnlSettings } from "@/lib/postnl/settingsService";

vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/postnl/settingsService", () => ({ getPostnlSettings: vi.fn() }));
vi.mock("@/lib/postnl/shipment", () => ({ createShipmentForOrder: vi.fn() }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("automatic PostNL queue", () => {
  it("only enqueues the selected shipping rate and never replaces an existing shipment", async () => {
    vi.stubEnv("POSTNL_AUTO_LABELS_ENABLED", "true");
    vi.stubEnv("POSTNL_AUTO_SHIPPING_RATES", "Aangetekend");
    vi.mocked(getPostnlSettings).mockResolvedValue({ testMode: true } as Awaited<ReturnType<typeof getPostnlSettings>>);
    vi.mocked(query).mockResolvedValue([]);

    await enqueuePaidPostnlOrder("shop", "order", "#123", ["Ophalen"]);
    expect(query).not.toHaveBeenCalled();
    await enqueuePaidPostnlOrder("shop", "order", "#123", ["Aangetekend"]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("ON CONFLICT (shop_domain, order_id) DO NOTHING"),
      ["shop", "order", "#123", true]);
    expect(createShipmentForOrder).not.toHaveBeenCalled();
  });

  it("only submits a claimed order and carries its original mode into processing", async () => {
    vi.stubEnv("POSTNL_AUTO_LABELS_ENABLED", "true");
    vi.stubEnv("POSTNL_AUTO_SHIPPING_RATES", "Aangetekend");
    vi.mocked(query).mockResolvedValueOnce([{ order_id: "order", test_mode: true }]).mockResolvedValueOnce([]);

    await expect(processNextAutomaticPostnlOrder("shop")).resolves.toBe(true);
    await expect(processNextAutomaticPostnlOrder("shop")).resolves.toBe(false);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("FOR UPDATE SKIP LOCKED"), ["shop"]);
    expect(createShipmentForOrder).toHaveBeenCalledTimes(1);
    expect(createShipmentForOrder).toHaveBeenCalledWith("shop", "order", { testMode: true });
  });
});
