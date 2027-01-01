import { FIELD_LIBRARY, ProductTemplate, ShopifyProductType, FieldDef } from "./types";

function fields(...keys: string[]): FieldDef[] {
  return keys.map((k) => {
    const f = FIELD_LIBRARY[k];
    if (!f) throw new Error(`Unknown field key in template: ${k}`);
    return f;
  });
}

/** Clones a FIELD_LIBRARY entry into a dropdown with a fixed set of options — used where free text led to real create-ad failures (see below). */
function withOptions(key: string, options: string[]): FieldDef {
  const base = FIELD_LIBRARY[key];
  if (!base) throw new Error(`Unknown field key in template: ${key}`);
  return { ...base, kind: "select", options };
}

/**
 * iPhone's "model"/"type" attribute at GoedGeplaatst (categoryId 1737) is a
 * fixed enum, not free text — live-confirmed via a real "invalid value"
 * error (2026-10-12) when a merchant typed "19 pro max" / "17 pro max"
 * (no such models, and missing the required "iPhone " prefix). Copied
 * byte-for-byte from that error's "valid options" list, including its
 * quirks (lowercase "xr"/"xs"/"xsmax", no bare "9"/"10" since those were
 * marketed as X). Never hand-edit this without a fresh live confirmation.
 */
const IPHONE_MODEL_OPTIONS = [
  "iPhone 2G Original", "iPhone 3G", "iPhone 3GS", "iPhone 4", "iPhone 4S",
  "iPhone 5", "iPhone 5C", "iPhone 5S", "iPhone 6", "iPhone 6 Plus",
  "iPhone 6S", "iPhone 6S Plus", "iPhone 7", "iPhone 7 Plus", "iPhone 8",
  "iPhone 8 Plus", "iPhone 11", "iPhone 11 Pro", "iPhone 11 Pro Max",
  "iPhone 12", "iPhone 12 Mini", "iPhone 12 Pro", "iPhone 12 Pro Max",
  "iPhone 13", "iPhone 13 mini", "iPhone 13 Pro", "iPhone 13 Pro Max",
  "iPhone 14", "iPhone 14 Plus", "iPhone 14 Pro", "iPhone 14 Pro Max",
  "iPhone 15", "iPhone 15 Plus", "iPhone 15 Pro", "iPhone 15 Pro Max",
  "iPhone 16", "iPhone 16 Plus", "iPhone 16 Pro", "iPhone 16 Pro Max",
  "iPhone 16e", "iPhone 17 Air", "iPhone 17 Pro", "iPhone 17 Pro Max",
  "iPhone 17e", "iPhone 18 Pro", "iPhone 18 Pro Max", "iPhone Duo",
  "iPhone SE", "iPhone SE 2020", "iPhone SE (2022)", "iPhone X", "xr",
  "xs", "xsmax", "Overige typen",
];

/**
 * Same deal for "color" at categoryId 1737 — live-confirmed via the same
 * error when a merchant typed "Oranje" (not a supported color there at all).
 */
const IPHONE_COLOR_OPTIONS = ["Blauw", "Geel", "Goud", "Grijs", "Groen", "Paars", "Rood", "Roze", "Wit", "Zilver", "Zwart"];

/**
 * Dezelfde aanpak als iPhone's model/color hierboven, maar dan voor de
 * overige Apple-categorieën — live opgehaald via POST /attributes/ voor de
 * bijbehorende categoryId (zie lib/goedgeplaatst/categoryMap.ts), portal
 * "marktplaats", 2026-10-12. Elke categorie heeft zijn EIGEN kleur-/model-
 * enum bij GoedGeplaatst (bv. Apple Watch heeft wél "Oranje", iPhone niet)
 * — nooit hergebruiken tussen categorieën. Een categorie zonder
 * GoedGeplaatst-equivalent voor een veld (bv. geen "color" voor MacBook/
 * Mac mini, geen modelattribuut voor Apple Watch) krijgt hier bewust geen
 * dropdown — dat veld blijft vrije tekst, precies zoals
 * lib/goedgeplaatst/attributeMap.ts dat al documenteert.
 */
// Verfijnd t.o.v. de oude vier families (enkel nodig voor Marktplaats/
// GoedGeplaatst, waar "model" bij iPad toch al NERGENS naar een attribuut
// mapt — zie ipad.marktplaatsAttributes hieronder) zodat elke optie 1-op-1
// overeenkomt met een echt Apple-model met zijn eigen specs (zie
// lib/templates/modelSpecs.ts). Bestaande producten met de oude, kortere
// waarde ("iPad Air" etc.) blijven gewoon opgeslagen — ProductForm toont zo'n
// "legacy"-waarde als uitgeschakelde optie totdat iemand opnieuw kiest.
const IPAD_MODEL_OPTIONS = [
  "iPad (10th generation)", "iPad (11th generation)",
  "iPad mini (6th generation)", "iPad mini (A17 Pro)",
  "iPad Air 11-inch (M2)", "iPad Air 13-inch (M2)",
  "iPad Air 11-inch (M3)", "iPad Air 13-inch (M3)",
  "iPad Pro 11-inch (M2)", "iPad Pro 12.9-inch (M2)",
  "iPad Pro 11-inch (M4)", "iPad Pro 13-inch (M4)",
  "Overige modellen",
];
const IPAD_COLOR_OPTIONS = ["Blauw", "goud", "Grijs", "Groen", "Rose Goud", "Wit", "zilver", "Zwart", "Overige kleuren"];
const MACBOOK_MODEL_OPTIONS = ["MacBook", "MacBook Pro", "MacBook Air", "Overige modellen"];
// categoryId 350 (Apple Desktops) is gedeeld tussen iMac en Mac mini — de
// volledige live enum is ["iMac Pro","iMac","Mac Mini","Mac Pro","Powermac",
// "Overige modellen"], hieronder bewust gesplitst per producttype (zelfde
// scoping als de bestaande matchEnumSubstring-lijsten) zodat een iMac-
// formulier geen "Mac Mini" als optie toont en andersom.
const IMAC_MODEL_OPTIONS = ["iMac Pro", "iMac", "Overige modellen"];
const MACMINI_MODEL_OPTIONS = ["Mac Mini", "Mac Pro", "Powermac", "Overige modellen"];
const APPLE_WATCH_COLOR_OPTIONS = ["Blauw", "Geel", "Grijs", "Groen", "Oranje", "Paars", "Rood", "Roze", "Wit", "Zilver", "Zwart"];
// Was vrije tekst; vastgezet op een dropdown zodat specs (zie modelSpecs.ts)
// exact op de serie kunnen matchen — "watch_series" mapt sowieso al nergens
// naar een Marktplaats/GoedGeplaatst-attribuut (zie applewatch.marktplaatsAttributes).
const WATCH_SERIES_OPTIONS = ["Series 9", "Series 10", "Series 11", "SE 2", "SE 3", "Ultra 2", "Ultra 3", "Overige modellen"];

/**
 * "Schermformaat" was eerder bewust ongemapt gelaten bij GoedGeplaatst
 * (lib/goedgeplaatst/attributeMap.ts) omdat vrije tekst ("11\"", "11 inch",
 * "11.0") geen betrouwbare exacte match garandeert. Met een dropdown is dat
 * niet langer een probleem — live opgehaald (zelfde moment/portal als
 * hierboven) en nu ook daadwerkelijk gemapt, zie attributeMap.ts.
 */
const IPAD_SCREEN_SIZE_OPTIONS = ["7 inch", "8 inch", "9 inch", "10 inch", "11 inch", "12 inch", "13 inch"];
const MACBOOK_SCREEN_SIZE_OPTIONS = ["11 inch", "12 inch", "13 inch", "15 inch", "16 inch", "17 inch", "Overige groottes"];

const iphone: ProductTemplate = {
  productType: "iPhone",
  fields: [
    withOptions("model", IPHONE_MODEL_OPTIONS),
    ...fields("generation", "storage_gb"),
    withOptions("color", IPHONE_COLOR_OPTIONS),
    ...fields(
      "battery_percentage",
      "sim_type",
      "subscription",
      "simlock",
      "condition",
      "warranty_months",
      "accessories",
      "box_included",
      "cosmetic_notes",
      "cosmetic_highlight",
      "sell_price",
      "new_price",
      "manufacturer_name",
      "screen_size",
      "screen_type",
      "screen_resolution",
      "battery_info",
      "weight_grams",
      "dimensions_mm",
      "connector_type",
      "water_resistance",
    ),
    // "chip" is bij Mac verplicht (FIELD_LIBRARY.chip) — bij iPhone niet,
    // het wordt toch altijd automatisch ingevuld zodra "model" gekozen is.
    { ...FIELD_LIBRARY.chip, required: false },
  ],
  shopifyTitleFields: ["model", "storage_gb", "color"],
  shopifyFeatureFields: [
    "model", "storage_gb", "color", "sim_type", "battery_percentage", "condition", "warranty_months",
    "screen_size", "screen_type", "screen_resolution", "chip", "battery_info", "weight_grams", "dimensions_mm", "connector_type", "water_resistance",
  ],
  marktplaatsTitleExtraFields: ["battery_percentage", "warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["battery_percentage", "warranty_months", "condition", "sim_type", "cosmetic_highlight", "cosmetic_notes", "accessories", "box_included"],
  // Order matches the real Marktplaats "Telefoons | Apple" listing layout:
  // Conditie, Opslagcapaciteit, Abonnement, Simlock, Model, Batterijconditie,
  // Kleur, Handelsnaam fabrikant (EU GPSR field). "model" -> the real
  // discovered attribute key is "type" (marktplaats_attribute_mapping,
  // categoryId 225 — confirmed live against GoedGeplaatst's own /attributes/
  // for categoryId 1737 too, same key name "type"), was previously missing
  // here so the iPhone's model (e.g. "iPhone 15 Pro") never reached either
  // Marktplaats or GoedGeplaatst despite Shopify always having it.
  marktplaatsAttributes: [
    "condition",
    "storage_gb",
    "subscription",
    "simlock",
    "model",
    "battery_percentage",
    "color",
    "manufacturer_name",
  ],
};

const ipad: ProductTemplate = {
  productType: "iPad",
  fields: [
    withOptions("model", IPAD_MODEL_OPTIONS),
    ...fields("generation"),
    withOptions("screen_size", IPAD_SCREEN_SIZE_OPTIONS),
    ...fields("storage_gb"),
    withOptions("color", IPAD_COLOR_OPTIONS),
    ...fields(
      "wifi_cellular",
      "sim_type",
      "battery_percentage",
      "condition",
      "warranty_months",
      "apple_pencil_support",
      "accessories",
      "box_included",
      "cosmetic_notes",
      "cosmetic_highlight",
      "sell_price",
      "new_price",
      "subscription",
      "simlock",
      "manufacturer_name",
      "screen_type",
      "screen_resolution",
      "battery_info",
      "weight_grams",
      "dimensions_mm",
      "connector_type",
      "water_resistance",
    ),
    { ...FIELD_LIBRARY.chip, required: false },
  ],
  shopifyTitleFields: ["model", "storage_gb", "wifi_cellular"],
  shopifyFeatureFields: [
    "model", "screen_size", "storage_gb", "color", "wifi_cellular", "battery_percentage", "condition", "warranty_months", "apple_pencil_support",
    "screen_type", "screen_resolution", "chip", "battery_info", "weight_grams", "dimensions_mm", "connector_type", "water_resistance",
  ],
  marktplaatsTitleExtraFields: ["battery_percentage", "warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["battery_percentage", "warranty_months", "condition", "wifi_cellular", "apple_pencil_support", "cosmetic_highlight", "cosmetic_notes", "accessories", "box_included"],
  marktplaatsAttributes: [
    "condition",
    "storage_gb",
    "subscription",
    "simlock",
    "battery_percentage",
    "color",
    "manufacturer_name",
  ],
};

const macbook: ProductTemplate = {
  productType: "MacBook",
  fields: [
    withOptions("model", MACBOOK_MODEL_OPTIONS),
    withOptions("screen_size", MACBOOK_SCREEN_SIZE_OPTIONS),
    ...fields(
      "model_year",
      "chip",
      "cpu_variant",
      "gpu_variant",
      "ram_gb",
      "storage_gb",
      "color",
      "keyboard_layout",
      "battery_percentage",
      "cycle_count",
      "condition",
      "warranty_months",
      "accessories",
      "box_included",
      "cosmetic_notes",
      "cosmetic_highlight",
      "sell_price",
      "new_price",
      "manufacturer_name",
      "screen_type",
      "screen_resolution",
      "battery_info",
      "weight_grams",
      "dimensions_mm",
      "connector_type",
      "ram_options",
    ),
  ],
  shopifyTitleFields: ["model", "screen_size", "chip", "ram_gb", "storage_gb"],
  shopifyFeatureFields: [
    "model", "ram_gb", "storage_gb", "color", "chip", "battery_percentage", "condition", "warranty_months", "keyboard_layout", "cycle_count",
    "screen_type", "screen_resolution", "battery_info", "weight_grams", "dimensions_mm", "connector_type", "ram_options",
  ],
  // Advertentietitel: "MacBook Air M1 16GB 256GB grijs / 88% batt / zeer net / garantie"
  // — compact gehouden omdat Marktplaats max 60 tekens toelaat. RAM staat er
  // altijd bij (expliciete wens: RAM is voor een MacBook net zo bepalend als
  // opslag, dus mag nooit ontbreken, in tegenstelling tot de *Extra*-velden
  // verderop die bij een te lange titel wel mogen wegvallen).
  marktplaatsTitleFields: ["model", "chip", "ram_gb", "storage_gb", "color"],
  // Volgorde = prioriteit bij inkorten: popt van achteren af, dus
  // cosmetic_highlight (bijv. "Krasvrij") staat hier bewust VÓÓR condition —
  // condition valt eerder weg dan de highlight wanneer de titel te lang is.
  marktplaatsTitleExtraFields: ["battery_percentage", "warranty_months", "cosmetic_highlight", "condition"],
  marktplaatsDescriptionFields: ["battery_percentage", "warranty_months", "condition", "cycle_count", "cosmetic_highlight", "accessories", "cosmetic_notes"],
  marktplaatsAttributes: ["condition", "ram_gb", "storage_gb", "color", "chip", "manufacturer_name"],
};

const imac: ProductTemplate = {
  productType: "iMac",
  fields: [
    withOptions("model", IMAC_MODEL_OPTIONS),
    ...fields(
      "screen_size",
      "model_year",
      "chip",
      "ram_gb",
      "storage_gb",
      "gpu_variant",
      "color",
      "keyboard_included",
      "mouse_included",
      "condition",
      "warranty_months",
      "cosmetic_notes",
      "cosmetic_highlight",
      "sell_price",
      "new_price",
      "manufacturer_name",
      "screen_type",
      "screen_resolution",
      "weight_grams",
      "dimensions_mm",
      "connector_type",
      "ram_options",
    ),
  ],
  shopifyTitleFields: ["model", "screen_size", "chip", "ram_gb", "storage_gb"],
  shopifyFeatureFields: [
    "model", "ram_gb", "storage_gb", "color", "chip", "condition", "warranty_months", "keyboard_included", "mouse_included",
    "screen_type", "screen_resolution", "weight_grams", "dimensions_mm", "connector_type", "ram_options",
  ],
  marktplaatsTitleExtraFields: ["warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["warranty_months", "condition", "keyboard_included", "mouse_included", "cosmetic_highlight", "cosmetic_notes"],
  marktplaatsAttributes: ["condition", "ram_gb", "storage_gb", "color", "chip", "manufacturer_name"],
};

const macmini: ProductTemplate = {
  productType: "Mac mini",
  fields: [
    withOptions("model", MACMINI_MODEL_OPTIONS),
    ...fields(
      "model_year",
      "chip",
      "cpu_variant",
      "gpu_variant",
      "ram_gb",
      "storage_gb",
      "condition",
      "warranty_months",
      "accessories",
      "cosmetic_notes",
      "cosmetic_highlight",
      "sell_price",
      "new_price",
      "manufacturer_name",
      "weight_grams",
      "dimensions_mm",
      "connector_type",
      "ram_options",
    ),
  ],
  shopifyTitleFields: ["model", "chip", "ram_gb", "storage_gb"],
  shopifyFeatureFields: ["model", "ram_gb", "storage_gb", "chip", "condition", "warranty_months", "weight_grams", "dimensions_mm", "connector_type", "ram_options"],
  marktplaatsTitleExtraFields: ["warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["warranty_months", "condition", "cosmetic_highlight", "accessories", "cosmetic_notes"],
  marktplaatsAttributes: ["condition", "ram_gb", "storage_gb", "chip", "manufacturer_name"],
};

const applewatch: ProductTemplate = {
  productType: "Apple Watch",
  fields: [
    withOptions("watch_series", WATCH_SERIES_OPTIONS),
    ...fields("watch_case_size"),
    withOptions("color", APPLE_WATCH_COLOR_OPTIONS),
    ...fields(
      "watch_material",
      "watch_connectivity",
      "watch_band",
      "battery_percentage",
      "condition",
      "warranty_months",
      "accessories",
      "cosmetic_notes",
      "cosmetic_highlight",
      "sell_price",
      "new_price",
      "subscription",
      "simlock",
      "manufacturer_name",
      "screen_type",
      "battery_info",
      "weight_grams",
      "water_resistance",
    ),
    { ...FIELD_LIBRARY.chip, required: false },
  ],
  shopifyTitleFields: ["watch_series", "watch_case_size", "watch_connectivity"],
  shopifyFeatureFields: [
    "watch_series", "watch_case_size", "color", "watch_material", "watch_connectivity", "watch_band", "battery_percentage", "condition", "warranty_months",
    "screen_type", "chip", "battery_info", "weight_grams", "water_resistance",
  ],
  marktplaatsTitleExtraFields: ["battery_percentage", "warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["battery_percentage", "warranty_months", "condition", "watch_band", "cosmetic_highlight", "accessories", "cosmetic_notes"],
  marktplaatsAttributes: [
    "condition",
    "watch_case_size",
    "subscription",
    "simlock",
    "battery_percentage",
    "color",
    "manufacturer_name",
  ],
};

const powerbank: ProductTemplate = {
  productType: "Powerbank",
  fields: [
    { ...FIELD_LIBRARY.model, required: false },
    ...fields("sell_price", "warranty_months", "accessories", "cosmetic_notes"),
  ],
  shopifyTitleFields: ["model"],
  shopifyFeatureFields: ["model", "warranty_months"],
  marktplaatsTitleExtraFields: ["warranty_months"],
  marktplaatsDescriptionFields: ["warranty_months", "accessories", "cosmetic_notes"],
  marktplaatsAttributes: [],
};

/**
 * Hoesjes/toetsenbordcovers voor iPad (bv. Apple Magic Keyboard), tot nu toe
 * onterecht als productType "iPad" of "Accessoire" aangemaakt — "iPad" trekt
 * het volledige iPad-sjabloon (incl. verplicht storage_gb) erbij, "Accessoire"
 * heeft helemaal geen GoedGeplaatst-categorie. Dit is een eigen, lichter
 * sjabloon dat bij GoedGeplaatst-categorie 2261 ("Tablet-hoezen") hoort —
 * zie lib/goedgeplaatst/categoryMap.ts — en geen opslag/RAM/simkaart-velden
 * vereist die voor een hoesje niet van toepassing zijn.
 */
const tabletCase: ProductTemplate = {
  productType: "Tablet-hoes",
  fields: [
    ...fields("model"),
    withOptions("screen_size", IPAD_SCREEN_SIZE_OPTIONS),
    withOptions("color", IPAD_COLOR_OPTIONS),
    ...fields("condition", "warranty_months", "manufacturer_name", "accessories", "box_included", "cosmetic_notes", "cosmetic_highlight", "sell_price", "new_price"),
  ],
  shopifyTitleFields: ["model", "screen_size"],
  shopifyFeatureFields: ["model", "screen_size", "color", "condition", "warranty_months", "manufacturer_name"],
  marktplaatsTitleExtraFields: ["warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["warranty_months", "condition", "cosmetic_highlight", "cosmetic_notes", "accessories", "box_included"],
  marktplaatsAttributes: ["condition", "screen_size"],
};

/**
 * Losse Apple Pencil (1e/2e generatie of Pro) — geen eigen GoedGeplaatst-
 * categorie bestaat hiervoor (volledige boomstructuur live nagekeken,
 * 2027-01-01); de dichtstbijzijnde match is categoryId 1743 ("Mobiele
 * telefoons | Toebehoren en Onderdelen", zie categoryMap.ts). Zelfde reden
 * als Tablet-hoes om een eigen, lichter sjabloon te hebben in plaats van het
 * brede, ongemapte producttype "Accessoire" te gebruiken.
 */
const applePencil: ProductTemplate = {
  productType: "Apple Pencil",
  fields: [
    { ...FIELD_LIBRARY.model, required: false },
    ...fields("condition", "warranty_months", "manufacturer_name", "accessories", "box_included", "cosmetic_notes", "cosmetic_highlight", "sell_price", "new_price"),
  ],
  shopifyTitleFields: ["model"],
  shopifyFeatureFields: ["model", "condition", "warranty_months", "manufacturer_name"],
  marktplaatsTitleExtraFields: ["warranty_months", "cosmetic_highlight"],
  marktplaatsDescriptionFields: ["warranty_months", "condition", "cosmetic_highlight", "cosmetic_notes", "accessories", "box_included"],
  marktplaatsAttributes: ["condition"],
};

export const PRODUCT_TEMPLATES: Record<ShopifyProductType, ProductTemplate> = {
  iPhone: iphone,
  iPad: ipad,
  MacBook: macbook,
  iMac: imac,
  "Mac mini": macmini,
  "Apple Watch": applewatch,
  Powerbank: powerbank,
  "Tablet-hoes": tabletCase,
  "Apple Pencil": applePencil,
};

export function getTemplate(productType: string): ProductTemplate | undefined {
  return PRODUCT_TEMPLATES[productType as ShopifyProductType];
}

export function listProductTypes(): ShopifyProductType[] {
  return Object.keys(PRODUCT_TEMPLATES) as ShopifyProductType[];
}
