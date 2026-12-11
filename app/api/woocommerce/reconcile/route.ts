import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { fetchAllWoocommerceProducts } from "@/lib/woocommerce/client";
import { listProducts, setProductMetafields } from "@/lib/shopify/client";
import { query } from "@/lib/db";
import { logSync } from "@/lib/logging";
import { WOOCOMMERCE_SOURCE_NAMESPACE, WOOCOMMERCE_SOURCE_KEY, WOOCOMMERCE_SOURCE_VALUE, getImportCutoffDate } from "@/lib/woocommerce/config";
import { stockQuantityFor } from "@/lib/woocommerce/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function normTitle(s: string): string {
  return s.toLowerCase().trim().replace(/\s+/g, " ");
}

/**
 * ONE-TIME backfill, never part of the recurring sync (lib/woocommerce/
 * sync.ts) — that module's whole safety guarantee is that it NEVER matches
 * onto an existing Shopify product by title, only ever by an already-
 * stored woocommerce_product_link row. This route is the one deliberate,
 * human-reviewed exception: an earlier manual bulk import already created
 * ~170 Shopify products mirroring most of the WooCommerce catalog, with no
 * link table to show for it. Without this one-off backfill, the recurring
 * sync would see every one of those as "new" and create a duplicate.
 *
 * dryRun (default true): computes and returns the matches WITHOUT writing
 * anything — call with {"dryRun": false} only after reviewing the dry-run
 * output. A match requires an EXACT (normalized) title match against a
 * Shopify product that is not already linked to a different WooCommerce
 * product; anything ambiguous (zero or multiple candidates) is reported,
 * never guessed.
 */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { dryRun?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    // empty body is fine — defaults to dry run
  }
  const dryRun = body.dryRun !== false;

  const [wcProducts, shopifyProducts, existingLinks] = await Promise.all([
    fetchAllWoocommerceProducts(),
    listProducts(250),
    query<{ shopify_product_id: string }>("SELECT shopify_product_id FROM woocommerce_product_link"),
  ]);

  const alreadyLinkedShopifyIds = new Set(existingLinks.map((l) => l.shopify_product_id));
  const shopifyByTitle = new Map<string, { id: number; title: string }[]>();
  for (const p of shopifyProducts) {
    if (alreadyLinkedShopifyIds.has(String(p.id))) continue;
    const key = normTitle(p.title);
    if (!shopifyByTitle.has(key)) shopifyByTitle.set(key, []);
    shopifyByTitle.get(key)!.push({ id: p.id, title: p.title });
  }

  const matched: { woocommerceId: number; woocommerceName: string; shopifyId: number; shopifyTitle: string }[] = [];
  const ambiguous: { woocommerceId: number; woocommerceName: string; candidates: number[] }[] = [];
  const willBeCreated: { woocommerceId: number; woocommerceName: string; dateCreated: string }[] = [];
  const unmatchedTooOld: { woocommerceId: number; woocommerceName: string; dateCreated: string }[] = [];
  const cutoff = getImportCutoffDate();

  for (const wc of wcProducts) {
    const candidates = shopifyByTitle.get(normTitle(wc.name)) ?? [];
    if (candidates.length === 1) {
      matched.push({ woocommerceId: wc.id, woocommerceName: wc.name, shopifyId: candidates[0].id, shopifyTitle: candidates[0].title });
    } else if (candidates.length > 1) {
      ambiguous.push({ woocommerceId: wc.id, woocommerceName: wc.name, candidates: candidates.map((c) => c.id) });
    } else if (wc.status === "publish") {
      // Mirrors lib/woocommerce/sync.ts's own cutoff check exactly, so this
      // preview matches what a real sync run would actually do.
      if (new Date(wc.date_created_gmt + "Z") >= cutoff) {
        willBeCreated.push({ woocommerceId: wc.id, woocommerceName: wc.name, dateCreated: wc.date_created_gmt });
      } else {
        unmatchedTooOld.push({ woocommerceId: wc.id, woocommerceName: wc.name, dateCreated: wc.date_created_gmt });
      }
    }
  }

  if (dryRun) {
    return NextResponse.json({
      dryRun: true,
      wouldLink: matched.length,
      ambiguous,
      wouldCreateAsNew: willBeCreated,
      excludedTooOld: unmatchedTooOld,
      sampleMatches: matched.slice(0, 20),
    });
  }

  const wcById = new Map(wcProducts.map((w) => [w.id, w]));

  let linked = 0;
  for (const m of matched) {
    const wc = wcById.get(m.woocommerceId);
    // content_sync_enabled = false: per explicit instruction, these ~129
    // products only ever get their STOCK kept in sync from here on — never
    // their name/photos/description, which the earlier manual import
    // already set up correctly. last_stock_quantity/last_wc_status are
    // pre-seeded with WooCommerce's CURRENT values so the very next real
    // sync run doesn't treat an unrelated status quirk as a change.
    await query(
      `INSERT INTO woocommerce_product_link
         (woocommerce_product_id, shopify_product_id, last_stock_quantity, last_wc_status, content_sync_enabled, created_at, updated_at)
       VALUES ($1, $2, $3, $4, false, now(), now())
       ON CONFLICT (woocommerce_product_id) DO NOTHING`,
      [m.woocommerceId, String(m.shopifyId), wc ? stockQuantityFor(wc) : null, wc?.status ?? null]
    );
    // Mark the existing (manually/bulk-imported) Shopify product as
    // WooCommerce-sourced — same metafield the recurring sync sets at
    // creation time for a brand-new product, so the webhook gating in
    // products-create/update also applies to these going forward.
    await setProductMetafields(String(m.shopifyId), [
      { namespace: WOOCOMMERCE_SOURCE_NAMESPACE, key: WOOCOMMERCE_SOURCE_KEY, value: WOOCOMMERCE_SOURCE_VALUE, type: "single_line_text_field" },
    ]).catch(() => {});
    linked++;
  }
  await logSync({ action: "woocommerce_reconcile", message: `${linked} bestaande producten gekoppeld (eenmalige backfill).` });

  return NextResponse.json({ dryRun: false, linked, ambiguous, wouldCreateAsNew: willBeCreated, excludedTooOld: unmatchedTooOld });
}
