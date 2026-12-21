import { describe, expect, it } from "vitest";
import { automaticPostnlBlockReason } from "@/lib/postnl/autoEligibility";

const lineItem = { title: "Test", quantity: 1, price: "399.00", requiresShipping: true };
const order = {
  name: "#1234", orderNumber: 1234, currency: "EUR", financialStatus: "PAID",
  fulfillmentStatus: "UNFULFILLED", cancelled: false, test: false, taxesIncluded: true,
  shippingRates: ["Aangetekend"], shippingAddress: { countryCode: "NL" },
  subtotal: "349.00", totalTax: "0.00", completeLineItems: true, lineItems: [lineItem],
};
const rates = ["Aangetekend"];

describe("automatic PostNL eligibility", () => {
  it("accepts a paid Dutch order on the selected shipping rate", () => {
    expect(automaticPostnlBlockReason(order, rates)).toBeNull();
  });

  it("accepts multiple line items and quantities — they all fit on one label", () => {
    expect(automaticPostnlBlockReason({ ...order, lineItems: [{ ...lineItem, quantity: 2 }] }, rates)).toBeNull();
    expect(automaticPostnlBlockReason(
      { ...order, lineItems: [lineItem, { ...lineItem, title: "Hoesje" }] },
      rates
    )).toBeNull();
  });

  it.each([
    { shippingRates: ["Ophalen"] },
    { shippingRates: ["Aangetekend", "Ophalen"] },
    { fulfillmentStatus: "PARTIALLY_FULFILLED" },
    { lineItems: [{ ...lineItem, giftCard: true }] },
    { lineItems: [{ ...lineItem, requiresShipping: false }] },
    { lineItems: [] },
    { financialStatus: "PENDING" },
    { test: true },
    { cancelled: true },
    { shippingAddress: { countryCode: "DE" } },
    { taxesIncluded: false, totalTax: "73.29" },
  ])("holds orders for manual processing when needed (%o)", (change) => {
    expect(automaticPostnlBlockReason({ ...order, ...change }, rates)).toBeTruthy();
  });

  it("also accepts a paid Belgian eurobestelling onto the auto-queue (country/currency gate only — product-code and insurance checks happen in decidePostnlShipmentPlan)", () => {
    expect(automaticPostnlBlockReason({ ...order, shippingAddress: { countryCode: "BE" } }, rates)).toBeNull();
  });
});
