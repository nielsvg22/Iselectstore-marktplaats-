// Shared vocabulary for product templates. Every field here maps 1:1 to a
// Shopify metafield under the `mkt` namespace (see lib/shopify/metafields.ts).
// This is intentionally flat — Shopify stays the single source of truth,
// this module only describes *which* fields exist per product type and how
// they're used downstream (Shopify title, Shopify "kenmerken", Marktplaats
// title/description/attributes).

export type ShopifyProductType =
  | "iPhone"
  | "iPad"
  | "MacBook"
  | "iMac"
  | "Mac mini"
  | "Apple Watch"
  | "Powerbank"
  | "Tablet-hoes"
  | "Apple Pencil";

export type FieldKind = "text" | "number" | "select" | "boolean" | "textarea";

export interface FieldDef {
  /** Internal field key — also the Shopify metafield key under namespace `mkt`. */
  key: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  options?: string[];
  /** Free-text help shown in the admin form. */
  help?: string;
  /** Used when the Shopify metafield is empty — e.g. constant manufacturer info. */
  default?: string;
}

export interface ProductTemplate {
  productType: ShopifyProductType;
  /** All fields the "new product" form shows for this type. */
  fields: FieldDef[];

  /**
   * Fields used to build the clean Shopify title, in order.
   * NEVER includes battery/warranty — see FASE 13 / rule #9.
   */
  shopifyTitleFields: string[];

  /** Fields shown as separate Shopify "kenmerken" (metafields), not folded into the title. */
  shopifyFeatureFields: string[];

  /**
   * Fields appended to the Shopify title *only* for the Marktplaats title,
   * always battery + warranty per the spec — kept as a template field so a
   * future product type could opt out without touching the generator.
   */
  marktplaatsTitleExtraFields: string[];

  /**
   * Fields used to compose the *core* (before the " / …" extras) of the
   * Marktplaats advertentie title, in order. When omitted the clean Shopify
   * title is used unchanged. MacBook uses a slimmer set (zonder schermformaat
   * en RAM) zodat de 60-tekenslimiet ruimte laat voor batt/conditie/garantie.
   */
  marktplaatsTitleFields?: string[];

  /** Fields used to compose the Marktplaats description body, in display order. */
  marktplaatsDescriptionFields: string[];

  /**
   * Internal fields we *intend* to map to Marktplaats category attributes.
   * The actual attribute key/allowed values are resolved at runtime against
   * the live (or mocked) category attribute list — never hardcoded here.
   */
  marktplaatsAttributes: string[];
}

export const FIELD_LIBRARY: Record<string, FieldDef> = {
  model: { key: "model", label: "Model", kind: "text", required: true },
  // kind blijft "number" (metafieldTypeFor leidt het Shopify-metafieldtype
  // — number_integer, al live zo gedefinieerd — rechtstreeks van kind af;
  // "select" zou dat stilzwijgend naar tekst omzetten). `options` beperkt
  // alleen het invoerveld tot een dropdown: een los getal maakte een
  // typefout zoals "120" i.p.v. "128" mogelijk, wat Shopify prima
  // accepteert maar bij GoedGeplaatst pas bij het syncen hard afketst
  // ("invalid value for attributes[0] ... valid options: 8 GB, 16 GB,
  // 32 GB, 64 GB, 128 GB, 256 GB, 512 GB, 1 TB" — live bevestigd op
  // 2026-10-20). Deze exacte lijst dekt ook iPad's eigen, iets kleinere
  // geldige set (lib/goedgeplaatst/attributeMap.ts's IPAD_CAPACITY_VALUES
  // mist alleen "8" — geen bestaand iPad-model heeft dat sowieso) en
  // MacBook/iMac/Mac mini (die bucketHarddisk toch in een bandbreedte
  // groepeert, dus elke waarde hier is daar geldig).
  storage_gb: {
    key: "storage_gb",
    label: "Opslag (GB)",
    kind: "number",
    required: true,
    options: ["8", "16", "32", "64", "128", "256", "512", "1024"],
  },
  color: { key: "color", label: "Kleur", kind: "text", required: true },
  battery_percentage: { key: "battery_percentage", label: "Batterijconditie (%)", kind: "number", required: false },
  condition: {
    key: "condition",
    label: "Conditie",
    kind: "select",
    required: true,
    options: ["Nieuw", "Als nieuw", "Zeer nette staat", "Nette staat", "Zichtbare gebruikssporen"],
  },
  warranty_months: { key: "warranty_months", label: "Garantie (maanden)", kind: "number", required: false },
  accessories: { key: "accessories", label: "Accessoires", kind: "textarea", required: false },
  box_included: { key: "box_included", label: "Doos aanwezig", kind: "boolean", required: false },
  cosmetic_notes: { key: "cosmetic_notes", label: "Uiterlijke staat (opmerking)", kind: "textarea", required: false },
  // Korte highlight (bijv. "Krasvrij") — apart van cosmetic_notes (een hele
  // alinea, te lang voor de 60-tekens Marktplaats-titel): komt zowel in de
  // titel (als laatste, dus eerste die wegvalt bij inkorten — zie
  // titleGenerator.ts) als in de "Specificaties:"-sectie van de beschrijving.
  cosmetic_highlight: { key: "cosmetic_highlight", label: "Cosmetische highlight (titel + beschrijving)", kind: "text", required: false },
  sell_price: { key: "sell_price", label: "Verkoopprijs", kind: "number", required: true },
  new_price: { key: "new_price", label: "Nieuwprijs (indien bekend)", kind: "number", required: false },

  // iPhone / iPad
  generation: { key: "generation", label: "Generatie / variant", kind: "text", required: false },
  sim_type: { key: "sim_type", label: "SIM", kind: "select", required: false, options: ["Fysieke SIM", "eSIM", "Fysieke SIM + eSIM"] },
  wifi_cellular: { key: "wifi_cellular", label: "Wi-Fi / Cellular", kind: "select", required: false, options: ["Wi-Fi", "Wi-Fi + Cellular"] },
  apple_pencil_support: { key: "apple_pencil_support", label: "Apple Pencil ondersteuning", kind: "boolean", required: false },

  // Verplichte Marktplaats-kenmerken voor telefoons/tablets/wearables met SIM
  subscription: {
    key: "subscription",
    label: "Abonnement",
    kind: "select",
    required: false,
    options: ["Zonder abonnement", "Met abonnement"],
    default: "Zonder abonnement",
  },
  simlock: {
    key: "simlock",
    label: "Simlock",
    kind: "select",
    required: false,
    options: ["Zonder simlock", "Met simlock"],
    default: "Zonder simlock",
  },

  // EU GPSR-verplichte fabrikantnaam (constant voor alle Apple-producten)
  manufacturer_name: { key: "manufacturer_name", label: "Handelsnaam fabrikant", kind: "text", required: false, default: "Apple" },

  // MacBook / iMac / Mac mini
  screen_size: { key: "screen_size", label: "Schermformaat", kind: "text", required: false },
  model_year: { key: "model_year", label: "Modeljaar", kind: "number", required: false },
  chip: { key: "chip", label: "Chip", kind: "text", required: true },
  cpu_variant: { key: "cpu_variant", label: "CPU-variant", kind: "text", required: false },
  gpu_variant: { key: "gpu_variant", label: "GPU-variant", kind: "text", required: false },
  ram_gb: { key: "ram_gb", label: "RAM (GB)", kind: "number", required: true },
  keyboard_layout: { key: "keyboard_layout", label: "Toetsenbordindeling", kind: "text", required: false },
  cycle_count: { key: "cycle_count", label: "Laadcycli", kind: "number", required: false },
  keyboard_included: { key: "keyboard_included", label: "Toetsenbord aanwezig", kind: "boolean", required: false },
  mouse_included: { key: "mouse_included", label: "Muis aanwezig", kind: "boolean", required: false },

  // Algemene specificaties (SEO) — fabrieksspecs per model, auto-ingevuld
  // zodra het model/serie/chip gekozen wordt (zie lib/templates/modelSpecs.ts),
  // maar hier bewust GEEN onderdeel van shopifyTitleFields/marktplaatsAttributes/
  // marktplaatsTitleFields/marktplaatsDescriptionFields in registry.ts — puur
  // extra Shopify-kenmerken die de "Algemene specificaties"-accordion vullen
  // (main-product.liquid), zodat de al bestaande Marktplaats/GoedGeplaatst-
  // koppeling niet verandert.
  screen_type: { key: "screen_type", label: "Schermtype", kind: "text", required: false },
  screen_resolution: { key: "screen_resolution", label: "Resolutie", kind: "text", required: false },
  battery_info: { key: "battery_info", label: "Accuduur (fabrieksopgave)", kind: "text", required: false },
  weight_grams: { key: "weight_grams", label: "Gewicht (g)", kind: "number", required: false },
  dimensions_mm: { key: "dimensions_mm", label: "Afmetingen (mm)", kind: "text", required: false },
  // Vrije tekst (niet "select") omdat Mac-aansluitingen vaak een opsomming
  // zijn (bv. "Drie Thunderbolt 4-poorten; HDMI; ...") terwijl iPhone/iPad
  // altijd gewoon "USB-C" of "Lightning" krijgen via auto-aanvullen.
  connector_type: { key: "connector_type", label: "Aansluiting", kind: "text", required: false },
  water_resistance: { key: "water_resistance", label: "Waterbestendigheid", kind: "text", required: false },
  ram_options: { key: "ram_options", label: "Beschikbare RAM-configuraties (fabrieksopgave)", kind: "text", required: false },

  // Apple Watch
  watch_series: { key: "watch_series", label: "Serie", kind: "text", required: true },
  watch_case_size: { key: "watch_case_size", label: "Kastmaat", kind: "text", required: true },
  watch_material: { key: "watch_material", label: "Materiaal", kind: "text", required: false },
  watch_band: { key: "watch_band", label: "Bandje", kind: "text", required: false },
  watch_connectivity: { key: "watch_connectivity", label: "Connectiviteit", kind: "select", required: true, options: ["GPS", "GPS + Cellular"] },
};

function fields(...keys: string[]): FieldDef[] {
  return keys.map((k) => {
    const f = FIELD_LIBRARY[k];
    if (!f) throw new Error(`Unknown field key in template: ${k}`);
    return f;
  });
}
