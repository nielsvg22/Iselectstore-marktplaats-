import { ProductTemplate } from "../templates/types";
import { FIELD_LIBRARY } from "../templates/types";

// Marktplaats' eigen titelveld telt af met "N/60" (hz-TextField-characterCountAmount)
// — 60 tekens, geverifieerd op het echte plaatsingsformulier. Onze eigen validator
// moet dezelfde grens hanteren, anders wordt een te lange titel pas daar afgekeurd.
const MARKTPLAATS_TITLE_MAX_LENGTH = 60;

function humanizeValue(key: string, value: string): string {
  if (key === "storage_gb") return Number(value) === 1024 ? "1TB" : `${value}GB`;
  if (key === "ram_gb") return `${value}GB`;
  if (key === "battery_percentage") return `${value}%`;
  return value;
}

/**
 * True when `needle` already appears as a whole word inside `haystack` —
 * used to skip a title part that's already baked into an earlier one.
 * Confirmed live: custom.model is free text (no Shopify choices
 * validation, unlike condition/sim_type), so a merchant can type the chip
 * name straight into it ("MacBook Air M1") instead of leaving that to the
 * separate chip field — without this check that produced "MacBook Air M1
 * M1" once chip ("M1") got appended again.
 */
function containsWholeWord(haystack: string, needle: string): boolean {
  const trimmed = needle.trim();
  if (!trimmed) return false;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|\\s)${escaped}(\\s|$)`, "i").test(haystack);
}

/**
 * Clean Shopify title — built ONLY from shopifyTitleFields.
 * NEVER includes battery condition or warranty (rule #9 / acceptance #5-6).
 */
export function generateShopifyTitle(template: ProductTemplate, data: Record<string, string>): string {
  const parts: string[] = [];
  for (const key of template.shopifyTitleFields) {
    const value = data[key];
    if (!value || value.trim().length === 0) continue;
    const humanized = humanizeValue(key, value);
    if (containsWholeWord(parts.join(" "), humanized)) continue;
    parts.push(humanized);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Marktplaats title = core (Shopify title, of een slimmere kern via
 * `template.markplaatatsTitleFields`) + korte extras (batt / conditie /
 * garantie), compact genoeg om binnen de 60 tekens te blijven.
 */
// Kleurnamen inkorten voor de advertentietitel ("Space Grey" -> "grijs") —
// de volledige waarde blijft staan in het `mkt.color`-attribuut.
const COLOR_SHORT: Record<string, string> = {
  "space grey": "grijs",
  "space gray": "grijs",
  "space black": "zwart",
  gray: "grijs",
  grijs: "grijs",
  silver: "zilver",
  zilver: "zilver",
  black: "zwart",
  zwart: "zwart",
  white: "wit",
  wit: "wit",
  gold: "goud",
  goud: "goud",
  starlight: "sterrenlicht",
  midnight: "middernacht",
  blue: "blauw",
  blauw: "blauw",
  purple: "paars",
  paars: "paars",
  red: "rood",
  rood: "rood",
  green: "groen",
  groen: "groen",
  pink: "roze",
  roze: "roze",
};

// Conditie-akkorderingen voor de titel ("Zeer nette staat" -> "zeer net").
const CONDITION_SHORT: Record<string, string> = {
  "als nieuw": "als nieuw",
  "zeer nette staat": "zeer net",
  "nette staat": "net",
};

function shortTitleValue(key: string, value: string): string {
  const trimmed = value.trim();
  if (key === "color") return COLOR_SHORT[trimmed.toLowerCase()] ?? humanizeValue(key, trimmed);
  if (key === "condition") return CONDITION_SHORT[trimmed.toLowerCase()] ?? trimmed;
  return humanizeValue(key, trimmed);
}

export function generateMarktplaatsTitle(
  template: ProductTemplate,
  data: Record<string, string>,
  shopifyTitle: string,
  customTitle?: string
): string {
  if (customTitle && customTitle.trim().length > 0) {
    return customTitle.trim();
  }

  let fromTitleFields = "";
  if (template.marktplaatsTitleFields) {
    const titleFieldParts: string[] = [];
    for (const key of template.marktplaatsTitleFields) {
      const value = data[key];
      if (!value || value.trim().length === 0) continue;
      const short = shortTitleValue(key, value);
      if (containsWholeWord(titleFieldParts.join(" "), short)) continue;
      titleFieldParts.push(short);
    }
    fromTitleFields = titleFieldParts.join(" ").replace(/\s+/g, " ").trim();
  }
  // GoedGeplaatst/Marktplaats reject an empty or too-short title outright
  // ("missing field: externalAdId"'s sibling error, "title-too-short: field
  // too short: title (min 5 characters)" — confirmed live). That happens
  // whenever the structured mkt.* fields this core is built from were never
  // filled in on a product (true for products migrated in bulk without
  // going through this app's own editor), even though Shopify always has a
  // real, non-empty catalog title. Falling back to shopifyTitle here (which
  // orchestrator.ts itself falls back to product.title) means a concept ad
  // can never be rejected for a blank title again.
  const core = fromTitleFields.length > 0 ? fromTitleFields : shopifyTitle;

  const extras: string[] = [];
  for (const key of template.marktplaatsTitleExtraFields) {
    const value = data[key];
    if (!value || value.trim().length === 0) continue;
    if (key === "battery_percentage") {
      extras.push(`${value}% batt`);
    } else if (key === "warranty_months") {
      extras.push(`${value} mnd garantie`);
    } else {
      extras.push(`${shortTitleValue(key, value)}`);
    }
  }

  const rebuild = (ex: string[]): string => (ex.length > 0 ? `${core} / ${ex.join(" / ")}` : core);
  let title = rebuild(extras);

  if (title.length <= MARKTPLAATS_TITLE_MAX_LENGTH) {
    return title;
  }

  // Intelligent shortening: garantie eerst beknopter ("12 mnd garantie" ->
  // "garantie"), daarna extras één voor één vanaf het einde laten vallen
  // (conditie vóór batt), zodat de kern (model/chip/opslag/kleur) intact blijft.
  const remaining = [...extras];
  let garantieBeknopt = false;
  while (remaining.length > 0 && title.length > MARKTPLAATS_TITLE_MAX_LENGTH) {
    const last = remaining[remaining.length - 1];
    if (!garantieBeknopt && /^\d+ mnd garantie$/.test(last)) {
      garantieBeknopt = true;
      remaining[remaining.length - 1] = "garantie";
    } else {
      remaining.pop();
    }
    title = rebuild(remaining);
  }

  if (title.length > MARKTPLAATS_TITLE_MAX_LENGTH) {
    title = title.slice(0, MARKTPLAATS_TITLE_MAX_LENGTH - 1).trim() + "…";
  }

  return title;
}
