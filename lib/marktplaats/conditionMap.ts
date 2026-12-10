// Shared between feedBuilder.ts and mappingEngine.ts — kept in its own
// dependency-free module (not re-exported from feedBuilder.ts) because
// feedBuilder.ts itself imports from mappingEngine.ts; having mappingEngine
// import this map back from feedBuilder.ts created a circular import that
// left CONDITION_ATTRIBUTE_MAP undefined at module-init time.
//
// GoedGeplaatst's own live /attributes/ response for categoryId 1737
// confirmed the identical "condition" enum (["Nieuw","Refurbished","Zo goed
// als nieuw","Gebruikt","Niet werkend"]) and unit-suffixed "storage" values
// ("256 GB", "1 TB"), so this is one shared vocabulary, not two that happen
// to coincide — reuse, don't reimplement.
export const CONDITION_ATTRIBUTE_MAP: Record<string, string> = {
  "Als nieuw": "Zo goed als nieuw",
  "Zeer nette staat": "Zo goed als nieuw",
  "Nette staat": "Gebruikt",
  "Zichtbare gebruikssporen": "Gebruikt",
};

const CONDITION_STATUSES: Record<string, string> = {
  nieuw: "Nieuw",
  ongebruikt: "Nieuw",
  krasvrij: "Zo goed als nieuw",
  "krasvrij scherm": "Zo goed als nieuw",
  "krasvrij glas": "Zo goed als nieuw",
  "licht gebruikt": "Zo goed als nieuw",
  "zichtbaar gebruikt": "Gebruikt",
  "zo goed als nieuw": "Zo goed als nieuw",
  gebruikt: "Gebruikt",
  refurbished: "Refurbished",
  "niet werkend": "Niet werkend",
  ...Object.fromEntries(Object.entries(CONDITION_ATTRIBUTE_MAP).map(([key, value]) => [key.toLowerCase(), value])),
};

function conditionStatus(value: string): string | undefined {
  const key = value.trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*\((?:kopie|copy)\)$/, "");
  return Object.hasOwn(CONDITION_STATUSES, key) ? CONDITION_STATUSES[key] : undefined;
}

export function resolveListingCondition(title: string, description: string, conditionField: string): string | null {
  for (const rawLine of description.split("\n")) {
    const line = rawLine.replace(/^[\s•–-]+/, "").trim();
    const label = /^(?:conditie|cosmetische staat|uiterlijke staat|staat)\s*:\s*/i;
    if (!label.test(line) && !/^(?:zichtbaar gebruikt|licht gebruikt|ongebruikt|krasvrij(?: scherm| glas)?)\b/i.test(line)) continue;
    const value = conditionStatus(line.replace(label, "").split(/[,;.!]|\s+\+/)[0]);
    if (value) return value;
  }

  for (const part of title.split(/\/|\||\s+[–—-]\s+/)) {
    const value = conditionStatus(part.split(/\s+\+/)[0]);
    if (value) return value;
  }
  return conditionStatus(conditionField) ?? null;
}
