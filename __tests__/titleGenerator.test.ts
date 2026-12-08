import { describe, it, expect } from "vitest";
import { PRODUCT_TEMPLATES } from "@/lib/templates/registry";
import { generateShopifyTitle, generateMarktplaatsTitle } from "@/lib/marktplaats/titleGenerator";

describe("iPhone template — FASE 49 testcase", () => {
  const template = PRODUCT_TEMPLATES.iPhone;
  const data = {
    model: "iPhone 15 Pro",
    storage_gb: "256",
    color: "Natural Titanium",
    battery_percentage: "94",
    warranty_months: "12",
  };

  it("builds the clean Shopify title without battery/warranty", () => {
    const title = generateShopifyTitle(template, data);
    expect(title).toBe("iPhone 15 Pro 256GB Natural Titanium");
    expect(title).not.toMatch(/batt/i);
    expect(title).not.toMatch(/garantie/i);
  });

  it("builds the extended Marktplaats title", () => {
    const shopifyTitle = generateShopifyTitle(template, data);
    const mpTitle = generateMarktplaatsTitle(template, data, shopifyTitle);
    expect(mpTitle).toBe("iPhone 15 Pro 256GB Natural Titanium / 94% batt / garantie");
    expect(mpTitle.length).toBeLessThanOrEqual(60);
  });
});

describe("storage_gb humanization", () => {
  const template = PRODUCT_TEMPLATES.MacBook;

  it("shows 1TB instead of 1024GB", () => {
    const title = generateShopifyTitle(template, {
      model: "MacBook Pro",
      chip: "M5",
      ram_gb: "32",
      storage_gb: "1024",
    });
    expect(title).toBe("MacBook Pro M5 32GB 1TB");
  });

  it("keeps a plain GB suffix for every other size", () => {
    const title = generateShopifyTitle(template, {
      model: "MacBook Pro",
      chip: "M5",
      ram_gb: "32",
      storage_gb: "512",
    });
    expect(title).toBe("MacBook Pro M5 32GB 512GB");
  });
});

describe("MacBook template — FASE 49 testcase", () => {
  const template = PRODUCT_TEMPLATES.MacBook;
  const data = {
    model: "MacBook Pro",
    screen_size: '14"',
    chip: "M3 Pro",
    ram_gb: "18",
    storage_gb: "512",
    color: "Space Black",
    battery_percentage: "93",
    cycle_count: "87",
    warranty_months: "12",
  };

  it("builds the clean Shopify title without battery/warranty", () => {
    const title = generateShopifyTitle(template, data);
    expect(title).toBe('MacBook Pro 14" M3 Pro 18GB 512GB');
  });

  it("builds the extended Marktplaats title", () => {
    const shopifyTitle = generateShopifyTitle(template, data);
    const mpTitle = generateMarktplaatsTitle(template, data, shopifyTitle);
    expect(mpTitle).toBe("MacBook Pro M3 Pro 18GB 512GB zwart / 93% batt / garantie");
    expect(mpTitle.length).toBeLessThanOrEqual(60);
  });
});

describe("MacBook advertentietitel — afgesproken formaat", () => {
  const template = PRODUCT_TEMPLATES.MacBook;
  const data = {
    model: "MacBook Air",
    screen_size: "13,3 inch",
    chip: "M1",
    ram_gb: "8",
    storage_gb: "256",
    color: "Space Grey",
    condition: "Zeer nette staat",
    battery_percentage: "88",
    warranty_months: "12",
  };

  it("maakt 'Model Chip Opslag Kleur / batt / garantie' binnen 60 tekens — conditie valt als eerste weg (lager dan cosmetic_highlight/garantie)", () => {
    const shopifyTitle = generateShopifyTitle(template, data);
    const mpTitle = generateMarktplaatsTitle(template, data, shopifyTitle);
    expect(mpTitle).toBe("MacBook Air M1 8GB 256GB grijs / 88% batt / 12 mnd garantie");
    expect(mpTitle.length).toBeLessThanOrEqual(60);
    expect(mpTitle).not.toContain("13,3"); // schermformaat hoort niet in de MP-titel
    expect(mpTitle).toContain("8GB"); // RAM moet altijd in de MacBook-titel staan
  });

  it("houdt cosmetic_highlight boven conditie wanneer de titel te lang is (conditie valt als eerste weg)", () => {
    // battery/warranty bewust weggelaten — isoleert de highlight-vs-conditie
    // prioriteit zelf, los van garantie's eigen "verkort in plaats van
    // verwijderen"-gedrag.
    const shortData = { model: data.model, chip: data.chip, storage_gb: data.storage_gb, color: data.color, condition: data.condition };
    const shopifyTitle = generateShopifyTitle(template, shortData);
    const mpTitle = generateMarktplaatsTitle(template, { ...shortData, cosmetic_highlight: "Minimale gebruikssporen" }, shopifyTitle);
    expect(mpTitle).toContain("Minimale gebruikssporen");
    expect(mpTitle).not.toContain("zeer net");
    expect(mpTitle.length).toBeLessThanOrEqual(60);
  });
});

describe("Marktplaats title override", () => {
  it("uses the custom title verbatim when set", () => {
    const template = PRODUCT_TEMPLATES.iPhone;
    const data = { model: "iPhone 15 Pro", storage_gb: "256", color: "Natural Titanium" };
    const shopifyTitle = generateShopifyTitle(template, data);
    const mpTitle = generateMarktplaatsTitle(template, data, shopifyTitle, "Mijn eigen titel");
    expect(mpTitle).toBe("Mijn eigen titel");
  });
});

describe("Marktplaats title length limit", () => {
  it("shortens intelligently, dropping extras before the core title", () => {
    const template = PRODUCT_TEMPLATES.MacBook;
    const data = {
      model: "MacBook Pro",
      screen_size: '16"',
      chip: "M3 Max met 16-core CPU en 40-core GPU variant",
      ram_gb: "128",
      storage_gb: "8000",
      battery_percentage: "100",
      warranty_months: "24",
    };
    const shopifyTitle = generateShopifyTitle(template, data);
    const mpTitle = generateMarktplaatsTitle(template, data, shopifyTitle);
    expect(mpTitle.length).toBeLessThanOrEqual(60);
  });
});
