import { describe, it, expect, vi } from "vitest";
import type { ShopifyProduct } from "@/lib/shopify/client";

const structuredFieldsMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/shopify/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shopify/client")>();
  return { ...actual, getStructuredFields: structuredFieldsMock };
});
vi.mock("@/lib/logging", () => ({ logSync: vi.fn().mockResolvedValue(undefined) }));

const providerMock = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue({ ok: true, provider: "mock" }) }));
vi.mock("@/services/notifications/emailProviderFactory", () => ({
  createEmailProvider: vi.fn(() => ({ name: "mock", send: providerMock.send })),
}));

import { checkTemplateCompletenessAndNotify } from "@/lib/catalog/completenessCheck";

function makeProduct(partial: Partial<ShopifyProduct> = {}): ShopifyProduct {
  return {
    id: 1,
    title: "MacBook Neo 256GB blauw",
    product_type: "MacBook",
    vendor: "iSelectStore",
    body_html: null,
    images: [],
    variants: [{ id: 1, price: "999.00", compare_at_price: null, inventory_quantity: 1, inventory_management: "shopify", barcode: null }],
    ...partial,
  };
}

describe("checkTemplateCompletenessAndNotify", () => {
  it("skips an unrecognized product_type entirely — never reads fields or sends mail", async () => {
    structuredFieldsMock.mockClear();
    providerMock.send.mockClear();
    await checkTemplateCompletenessAndNotify("1", makeProduct({ product_type: "Onbekend type" }));
    expect(structuredFieldsMock).not.toHaveBeenCalled();
    expect(providerMock.send).not.toHaveBeenCalled();
  });

  it("stays silent when every required field is present and valid — sell_price comes from the variant, never a metafield", async () => {
    providerMock.send.mockClear();
    structuredFieldsMock.mockResolvedValue({
      model: "MacBook", chip: "M5", ram_gb: "8", storage_gb: "256",
      color: "Blauw", condition: "Als nieuw",
      // Geen sell_price hier — getStructuredFields geeft dat ook in het echt
      // nooit terug; makeProduct()'s variant.price moet dit alleen al dekken.
    });
    await checkTemplateCompletenessAndNotify("1", makeProduct());
    expect(providerMock.send).not.toHaveBeenCalled();
  });

  it("emails a clear, actionable alert — exactly the MacBook Neo bug (missing Chip/RAM, invalid condition)", async () => {
    providerMock.send.mockClear();
    structuredFieldsMock.mockResolvedValue({
      model: "MacBook Neo", condition: "krasvrij", color: "Blauw",
      // chip, ram_gb ontbreken
    });
    await checkTemplateCompletenessAndNotify("1", makeProduct());
    expect(providerMock.send).toHaveBeenCalledTimes(1);
    const payload = providerMock.send.mock.calls[0][0];
    expect(payload.subject).toContain("MacBook Neo 256GB blauw");
    expect(payload.text).toMatch(/Chip/);
    expect(payload.text).toMatch(/RAM/i);
    expect(payload.to).toBeTruthy();
  });
});
