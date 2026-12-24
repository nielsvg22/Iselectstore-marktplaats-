import { describe, expect, it } from "vitest";
import { decidePostnlShipmentPlan } from "@/lib/postnl/insurance";
import { PostnlSettings } from "@/lib/postnl/settingsService";

const baseSettings: PostnlSettings = {
  customerNumber: "1", customerCode: "1", locationCode: "1", customerEmail: null,
  senderName: null, senderCompany: null, senderStreet: null, senderHousenr: null, senderHousenrExt: null,
  senderZipcode: null, senderCity: null, senderCountry: "NL",
  returnStreet: null, returnHousenr: null, returnZipcode: null, returnCity: null, returnCountry: "NL",
  labelFormat: "A6", labelDescriptionTemplate: "{order_number} - bestelling",
  insuranceEnabled: true, insuranceStepCents: 25000, insuranceMaxCents: 500000,
  deliveryCodeEnabled: true, deliveryCodeMinValueCents: 25000,
  productCodeInsured: "3087", productOptionCharacteristic: "004", productOptionOption: "020",
  productCodeBelgium: null,
  fulfillmentMode: "manual", notifyCustomer: false, testMode: true,
};

describe("decidePostnlShipmentPlan", () => {
  it("keeps the exact existing Dutch behaviour (insured, with delivery code, product code 3087)", () => {
    const plan = decidePostnlShipmentPlan(baseSettings, 30000, "NL");
    expect(plan).toMatchObject({ blocked: false, insured: true, deliveryCodeRequired: true, productCode: "3087" });
  });

  it("keeps the exact existing Dutch behaviour below the insurance floor (plain product code 3085)", () => {
    const plan = decidePostnlShipmentPlan(baseSettings, 10000, "NL");
    expect(plan).toMatchObject({ blocked: false, insured: false, productCode: "3085" });
  });

  it("blocks Belgium entirely when no product code is configured yet", () => {
    const plan = decidePostnlShipmentPlan(baseSettings, 10000, "BE");
    expect(plan.blocked).toBe(true);
    expect(plan.productCode).toBeNull();
    expect(plan.blockReason).toMatch(/productcode voor België/i);
  });

  it("requests a delivery code for Belgium too, now that PostNL offers it for NL → BE (same threshold as NL)", () => {
    const settings = { ...baseSettings, productCodeBelgium: "4946" };
    const plan = decidePostnlShipmentPlan(settings, 30000, "BE");
    expect(plan.deliveryCodeRequired).toBe(true);
  });

  it("allows a plain (uninsured) Belgian shipment once a product code is configured", () => {
    const settings = { ...baseSettings, productCodeBelgium: "4946" };
    const plan = decidePostnlShipmentPlan(settings, 10000, "BE");
    expect(plan).toMatchObject({ blocked: false, insured: false, deliveryCodeRequired: false, productCode: "4946" });
  });

  it("insures a Belgian shipment that needs it (confirmed via PostNL's own sandbox API to accept Amounts/AmountType 02 for this product code), and also requests a delivery code above the threshold", () => {
    const settings = { ...baseSettings, productCodeBelgium: "4946" };
    const plan = decidePostnlShipmentPlan(settings, 300000, "BE");
    expect(plan).toMatchObject({ blocked: false, insured: true, deliveryCodeRequired: true, productCode: "4946" });
  });

  it("blocks any other destination country", () => {
    const plan = decidePostnlShipmentPlan(baseSettings, 10000, "DE");
    expect(plan.blocked).toBe(true);
    expect(plan.blockReason).toMatch(/Nederlandse en Belgische/i);
  });
});
