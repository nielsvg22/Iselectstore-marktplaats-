/**
 * GoedGeplaatst categoryId per Shopify product type, so the GoedGeplaatst
 * section on a product page can pre-select a category automatically instead
 * of making the user pick one by hand every time — confirmed live via a
 * real POST /categories/ call against this account's own GoedGeplaatst API
 * key (categoryId is GoedGeplaatst's OWN internal id space, NOT the same as
 * lib/marktplaats/feedBuilder.ts's ADMARKT_CATEGORY_MAP, which is a
 * different system's category tree — re-verify here if GoedGeplaatst
 * restructures their categories or a new product type is added).
 *
 * "Apple Watch" has no Apple-specific category on GoedGeplaatst (unlike
 * iPhone/iPad/MacBook/iMac) — 2455 "Smartwatches" is the closest real match,
 * same situation as ADMARKT_CATEGORY_MAP's own fallback for that product.
 */
export const POWERBANK_GOEDGEPLAATST_CATEGORY_ID = 2453;
export const TABLET_CASE_GOEDGEPLAATST_CATEGORY_ID = 2261;
// Geen specifieke "stylus/pen"-categorie bestaat bij GoedGeplaatst (volledige
// boomstructuur live nagekeken, 2027-01-01); dit is de beste algemene match
// voor een losse Apple Pencil. Bewust NIET hergebruikt voor het bredere
// producttype "Accessoire" (dat dekt te veel uiteenlopende dingen — hoesjes,
// laders, etc. — om één categorie te delen), zie lib/templates/registry.ts's
// eigen "Apple Pencil"-sjabloon voor dezelfde reden als Tablet-hoes kreeg.
export const APPLE_PENCIL_GOEDGEPLAATST_CATEGORY_ID = 1743;

export const GOEDGEPLAATST_CATEGORY_MAP: Record<string, number> = {
  iPhone: 1737, // Mobiele telefoons | Apple iPhone
  iPad: 2110, // Apple iPads
  MacBook: 351, // Apple Macbooks
  iMac: 350, // Apple Desktops
  "Mac mini": 350, // Apple Desktops
  "Apple Watch": 2455, // Smartwatches
  Powerbank: POWERBANK_GOEDGEPLAATST_CATEGORY_ID,
  "Tablet-hoes": TABLET_CASE_GOEDGEPLAATST_CATEGORY_ID, // Tablet-hoezen — hoesjes/toetsenbordcovers, geen echte tablet
  "Apple Pencil": APPLE_PENCIL_GOEDGEPLAATST_CATEGORY_ID, // Mobiele telefoons | Toebehoren en Onderdelen
};

export function resolveGoedgeplaatstCategoryId(productType: string): number | null {
  return GOEDGEPLAATST_CATEGORY_MAP[productType] ?? null;
}
