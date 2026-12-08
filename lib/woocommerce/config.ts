function envString(name: string): string | null {
  const raw = process.env[name];
  if (raw === undefined) return null;
  const value = raw.trim();
  return value.length === 0 ? null : value;
}

export interface WoocommerceConfig {
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

/**
 * null means the one-way BestBuyPhone -> iSelectStore sync is not
 * configured yet — every caller must treat that as "do nothing", never
 * invent a fallback/mock mode (this writes real Shopify products, unlike
 * GoedGeplaatst/Instagram/TikTok's mock modes which only ever talk to a
 * sandbox).
 */
export function getWoocommerceConfig(): WoocommerceConfig | null {
  const siteUrl = envString("WOOCOMMERCE_SITE_URL") || "https://bestbuyphone.nl";
  const consumerKey = envString("WOOCOMMERCE_CONSUMER_KEY");
  const consumerSecret = envString("WOOCOMMERCE_CONSUMER_SECRET");
  if (!consumerKey || !consumerSecret) return null;
  return { siteUrl: siteUrl.replace(/\/$/, ""), consumerKey, consumerSecret };
}

/** Metafield value that marks a Shopify product as owned by this importer — see lib/woocommerce/sync.ts's module comment for the full set of guarantees this implies. */
export const WOOCOMMERCE_SOURCE_NAMESPACE = "custom";
export const WOOCOMMERCE_SOURCE_KEY = "source";
export const WOOCOMMERCE_SOURCE_VALUE = "bestbuyphone";

/**
 * Per explicit instruction (2026-12-08): only WooCommerce products created
 * on/after Saturday morning (2026-12-05) may ever be newly created in
 * Shopify by this sync — everything older that isn't already linked (via
 * the one-time backfill, app/api/woocommerce/reconcile/route.ts) is
 * deliberately left alone rather than auto-created, since an unmatched-but-
 * older WooCommerce product is more likely a near-duplicate/rename of
 * something that already exists than genuinely new stock. Does NOT affect
 * stock/content sync for a product that's already linked — only gates
 * whether a *new* Shopify product ever gets created for one that isn't.
 */
export function getImportCutoffDate(): Date {
  const raw = envString("WOOCOMMERCE_IMPORT_CUTOFF_DATE") || "2026-12-05T00:00:00Z";
  return new Date(raw);
}
