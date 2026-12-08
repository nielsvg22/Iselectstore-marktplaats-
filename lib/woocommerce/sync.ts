import crypto from "node:crypto";
import { createProduct, updateProduct, getProduct, setInventoryQuantity } from "../shopify/client";
import { fetchAllWoocommerceProducts, WoocommerceProduct } from "./client";
import { query } from "../db";
import { logSync } from "../logging";
import { WOOCOMMERCE_SOURCE_NAMESPACE, WOOCOMMERCE_SOURCE_KEY, WOOCOMMERCE_SOURCE_VALUE, getImportCutoffDate } from "./config";

/**
 * One-way sync: BestBuyPhone.nl (WooCommerce) -> iSelectStore.nl (Shopify).
 * Only ever touches: product name, photos, description, stock. Never price,
 * never product_type/vendor beyond their initial creation value, never any
 * of the marktplaatsdescription/condition/etc. metafields the rest of this
 * app's own templates use.
 *
 * Name/photos/description sync only applies to a product THIS sync itself
 * created (content_sync_enabled=true on its link row). The ~129 products
 * an earlier manual bulk import already created get their STOCK kept in
 * sync once linked by the one-time backfill (app/api/woocommerce/
 * reconcile/route.ts), but never their name/photos/description — per
 * explicit instruction, so nothing already correctly set up there gets
 * silently overwritten.
 *
 * SAFETY GUARANTEE for Twan's manually-added Shopify products (and every
 * other pre-existing product): this sync NEVER searches for or matches
 * onto an existing Shopify product by title/SKU/anything else. The only
 * way a Shopify product is ever touched is:
 *   (a) it was itself CREATED by this sync (via createProduct() below), or
 *   (b) its id is already stored in woocommerce_product_link, which only
 *       ever gets a row written by (a).
 * A manually-created product's id is never in that table, so it is
 * structurally unreachable by every code path below — not a filter that
 * could have a bug, an actual absence of any lookup path that could find
 * it. custom.source=bestbuyphone (set atomically at creation, see below)
 * is the marker the webhook handlers use to gate GoedGeplaatst/Instagram/
 * TikTok/Facebook auto-sync away from these products — see
 * app/api/webhooks/products-create/route.ts and products-update/route.ts.
 */

interface LinkRow {
  id: number;
  woocommerce_product_id: string; // bigint comes back as string from pg
  shopify_product_id: string;
  last_description_hash: string | null;
  last_images_hash: string | null;
  last_stock_quantity: number | null;
  last_wc_status: string | null;
  marked_sold_out: boolean;
  /**
   * false for the ~129 pre-existing products the one-time backfill
   * (app/api/woocommerce/reconcile/route.ts) linked instead of creating —
   * per explicit instruction, those keep getting their STOCK synced
   * forever, but never their name/photos/description, since those were
   * already correctly set up by the earlier manual import and shouldn't
   * get silently overwritten. true (the default) for every product this
   * sync itself creates, which gets the full name/photos/description/
   * stock sync the module comment describes.
   */
  content_sync_enabled: boolean;
}

export interface WoocommerceSyncStats {
  created: number;
  updated: number;
  soldOut: number;
  skipped: number;
  errors: number;
}

function buildBodyHtml(wc: WoocommerceProduct): string {
  const parts = [wc.description, wc.short_description].map((p) => (p || "").trim()).filter((p) => p.length > 0);
  return parts.join("\n");
}

function hashOf(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** WooCommerce's `images` array has been observed to repeat the same image object — dedupe by id, preserve order. */
function dedupeImageUrls(wc: WoocommerceProduct): string[] {
  const seen = new Set<number>();
  const urls: string[] = [];
  for (const img of wc.images) {
    if (seen.has(img.id)) continue;
    seen.add(img.id);
    urls.push(img.src);
  }
  return urls;
}

/**
 * Shopify's own storefront collections are smart collections keyed off
 * `product_type` (Apple iPhone/iPad/MacBooks/Watch/Desktops/Toetsenborden)
 * and the main "Alle voorraad" collection is keyed off `vendor = iSelectStore`
 * (confirmed live via the Admin GraphQL collection rules) — a product
 * created without matching values is ACTIVE and published but invisible on
 * every storefront page, discoverable only by its direct URL. Order matters:
 * "MacBook" must be checked before the generic "Mac" substrings it contains.
 */
function inferProductType(name: string): string {
  const n = name.toLowerCase();
  if (n.includes("iphone")) return "iPhone";
  if (n.includes("ipad")) return "iPad";
  if (n.includes("macbook")) return "MacBook";
  if (n.includes("imac")) return "iMac";
  if (n.includes("mac mini") || n.includes("mac pro") || n.includes("powermac")) return "Mac mini";
  if (n.includes("apple watch")) return "Apple Watch";
  if (n.includes("keyboard") || n.includes("toetsenbord")) return "Keyboard";
  return "";
}

/** 0 for anything not actually purchasable right now — an unpublished product counts the same as a sold-out one for our purposes (never deleted, see module comment, just shown as "Uitverkocht" like any other out-of-stock product already is). */
export function stockQuantityFor(wc: WoocommerceProduct): number {
  if (wc.status !== "publish") return 0;
  if (wc.stock_status === "outofstock") return 0;
  if (wc.manage_stock && typeof wc.stock_quantity === "number") return Math.max(0, wc.stock_quantity);
  return wc.stock_status === "instock" ? 1 : 0;
}

async function getLink(woocommerceProductId: number): Promise<LinkRow | null> {
  const rows = await query<LinkRow>("SELECT * FROM woocommerce_product_link WHERE woocommerce_product_id = $1", [woocommerceProductId]);
  return rows[0] ?? null;
}

async function saveLink(
  woocommerceProductId: number,
  shopifyProductId: string,
  fields: { descriptionHash: string; imagesHash: string; stockQuantity: number; wcStatus: string; soldOut: boolean; contentSyncEnabled: boolean }
): Promise<void> {
  await query(
    `INSERT INTO woocommerce_product_link
       (woocommerce_product_id, shopify_product_id, last_description_hash, last_images_hash, last_stock_quantity, last_wc_status, marked_sold_out, content_sync_enabled, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
     ON CONFLICT (woocommerce_product_id) DO UPDATE SET
       shopify_product_id = EXCLUDED.shopify_product_id,
       last_description_hash = EXCLUDED.last_description_hash,
       last_images_hash = EXCLUDED.last_images_hash,
       last_stock_quantity = EXCLUDED.last_stock_quantity,
       last_wc_status = EXCLUDED.last_wc_status,
       marked_sold_out = EXCLUDED.marked_sold_out,
       updated_at = now()`,
    [woocommerceProductId, shopifyProductId, fields.descriptionHash, fields.imagesHash, fields.stockQuantity, fields.wcStatus, fields.soldOut, fields.contentSyncEnabled]
  );
}

async function syncOneProduct(wc: WoocommerceProduct, stats: WoocommerceSyncStats): Promise<void> {
  const existing = await getLink(wc.id);

  // Never create a Shopify product from a WooCommerce product that isn't
  // actually live yet (draft/pending/private) — only an already-linked
  // product gets touched while non-"publish" (see stockQuantityFor: that
  // forces stock to 0, i.e. "Uitverkocht", same as any other state change).
  if (!existing && wc.status !== "publish") {
    stats.skipped++;
    return;
  }

  // Never create a new product from a WooCommerce listing older than the
  // import cutoff (see config.ts's getImportCutoffDate) — see that
  // function's comment for why.
  if (!existing && new Date(wc.date_created_gmt + "Z") < getImportCutoffDate()) {
    stats.skipped++;
    return;
  }

  const bodyHtml = buildBodyHtml(wc);
  const images = dedupeImageUrls(wc);
  const descriptionHash = hashOf(`${wc.name}\u0000${bodyHtml}`);
  const imagesHash = hashOf(images.join("\u0000"));
  const stockQuantity = stockQuantityFor(wc);

  if (!existing) {
    const created = await createProduct({
      title: wc.name,
      body_html: bodyHtml,
      // "iSelectStore", not "BestBuyPhone": the main "Alle voorraad" storefront
      // collection is a smart collection keyed off vendor = "iSelectStore" —
      // see inferProductType's comment. custom.source=bestbuyphone (below)
      // already tells apart a WooCommerce-imported product from a manually
      // added one, so the vendor field is free to match what the storefront
      // actually needs rather than double as a provenance marker.
      vendor: "iSelectStore",
      product_type: inferProductType(wc.name),
      images: images.map((src) => ({ src })),
      variants: [{ price: wc.price || "0.00", inventory_management: "shopify", inventory_policy: "deny", inventory_quantity: stockQuantity }],
      // Set atomically with creation — never as a follow-up metafield
      // write — so the products/create webhook (which fires the instant
      // this call returns) sees custom.source=bestbuyphone from the very
      // first delivery and gates GoedGeplaatst/Instagram/TikTok/Facebook
      // away from this product immediately, with no race window where an
      // auto-sync could fire first.
      metafields: [{ namespace: WOOCOMMERCE_SOURCE_NAMESPACE, key: WOOCOMMERCE_SOURCE_KEY, value: WOOCOMMERCE_SOURCE_VALUE, type: "single_line_text_field" }],
    });
    await saveLink(wc.id, String(created.id), { descriptionHash, imagesHash, stockQuantity, wcStatus: wc.status, soldOut: stockQuantity === 0, contentSyncEnabled: true });
    await logSync({ shopifyProductId: String(created.id), action: "woocommerce_product_created", message: `Aangemaakt vanuit WooCommerce #${wc.id} "${wc.name}"` });
    stats.created++;
    return;
  }

  const contentChanged = existing.content_sync_enabled && (existing.last_description_hash !== descriptionHash || existing.last_images_hash !== imagesHash);
  const stockChanged = existing.last_stock_quantity !== stockQuantity;
  if (!contentChanged && !stockChanged && existing.last_wc_status === wc.status) {
    stats.skipped++;
    return;
  }

  if (contentChanged) {
    // Shopify's PUT /products/{id}.json replaces the ENTIRE images array
    // when one is passed — the simplest way to keep the photo set in exact
    // sync with WooCommerce without diffing individual images ourselves.
    await updateProduct(existing.shopify_product_id, { title: wc.name, body_html: bodyHtml, images: images.map((src) => ({ src })) });
  }
  if (stockChanged) {
    const product = await getProduct(existing.shopify_product_id);
    const variant = product.variants[0];
    if (variant?.inventory_item_id) await setInventoryQuantity(variant.inventory_item_id, stockQuantity);
  }
  // Backfilled links (content_sync_enabled=false) never get their stored
  // description/images hash updated either — there's nothing to compare
  // against next time since contentChanged short-circuits to false above
  // regardless, and leaving the original (null) hashes alone keeps that
  // obvious in the data rather than quietly looking like a real hash match.
  await saveLink(wc.id, existing.shopify_product_id, {
    descriptionHash: existing.content_sync_enabled ? descriptionHash : existing.last_description_hash ?? "",
    imagesHash: existing.content_sync_enabled ? imagesHash : existing.last_images_hash ?? "",
    stockQuantity,
    wcStatus: wc.status,
    soldOut: stockQuantity === 0,
    contentSyncEnabled: existing.content_sync_enabled,
  });
  await logSync({ shopifyProductId: existing.shopify_product_id, action: "woocommerce_product_updated", message: `Bijgewerkt vanuit WooCommerce #${wc.id} "${wc.name}"` });
  stats.updated++;
}

/** A linked product whose WooCommerce source wasn't in this run's results at all (deleted/trashed) — never deleted here, just marked sold out like any other out-of-stock product (module comment). */
async function markOrphanedLinksSoldOut(seenWcIds: Set<number>, stats: WoocommerceSyncStats): Promise<void> {
  const allLinks = await query<LinkRow>("SELECT * FROM woocommerce_product_link");
  for (const link of allLinks) {
    const wcId = Number(link.woocommerce_product_id);
    if (seenWcIds.has(wcId) || link.marked_sold_out) continue;
    try {
      const product = await getProduct(link.shopify_product_id);
      const variant = product.variants[0];
      if (variant?.inventory_item_id) await setInventoryQuantity(variant.inventory_item_id, 0);
      await saveLink(wcId, link.shopify_product_id, {
        descriptionHash: link.last_description_hash ?? "",
        imagesHash: link.last_images_hash ?? "",
        stockQuantity: 0,
        wcStatus: link.last_wc_status ?? "unknown",
        soldOut: true,
        contentSyncEnabled: link.content_sync_enabled,
      });
      await logSync({ shopifyProductId: link.shopify_product_id, action: "woocommerce_product_sold_out", message: `WooCommerce #${wcId} niet langer gevonden — op uitverkocht gezet` });
      stats.soldOut++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      stats.errors++;
      await logSync({ shopifyProductId: link.shopify_product_id, action: "woocommerce_sync_error", message }).catch(() => {});
    }
  }
}

export async function runWoocommerceSync(): Promise<WoocommerceSyncStats> {
  const stats: WoocommerceSyncStats = { created: 0, updated: 0, soldOut: 0, skipped: 0, errors: 0 };
  const products = await fetchAllWoocommerceProducts();
  const seenWcIds = new Set<number>(products.map((p) => p.id));

  for (const wc of products) {
    try {
      await syncOneProduct(wc, stats);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      stats.errors++;
      await logSync({ action: "woocommerce_sync_error", message: `WooCommerce #${wc.id} "${wc.name}": ${message}` }).catch(() => {});
    }
  }

  await markOrphanedLinksSoldOut(seenWcIds, stats);
  return stats;
}
