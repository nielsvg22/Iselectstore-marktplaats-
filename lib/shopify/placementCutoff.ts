export const SHOPIFY_PRODUCT_CREATED_AT_CUTOFF = Date.parse("2026-12-08T22:25:00+01:00");

export function isNewEnoughForPlacement(createdAt: string | null | undefined): boolean {
  return Date.parse(createdAt ?? "") >= SHOPIFY_PRODUCT_CREATED_AT_CUTOFF;
}
