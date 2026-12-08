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
