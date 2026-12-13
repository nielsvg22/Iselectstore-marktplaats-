import { query } from "../db";
import { SoldImageState, SoldImageStatus } from "./types";

// Existing installations may predate the marketplace retry column.
let marketplaceSchema: Promise<unknown> | undefined;
function ensureMarketplaceSchema() {
  marketplaceSchema ??= query(
    "ALTER TABLE sold_image_state ADD COLUMN IF NOT EXISTS marketplace_sync_after TIMESTAMPTZ"
  ).catch((error) => {
    marketplaceSchema = undefined;
    throw error;
  });
  return marketplaceSchema;
}

export async function getDueMarketplaceImageUpdates() {
  await ensureMarketplaceSchema();
  return query<{ shopify_product_id: string; cover_url: string; sync_after: string }>(
    `SELECT shopify_product_id,
            CASE WHEN status = 'applied' THEN sold_image_src ELSE original_image_src END AS cover_url,
            marketplace_sync_after::text AS sync_after
       FROM sold_image_state
      WHERE status IN ('applied', 'restored') AND marketplace_sync_after <= now()
      ORDER BY marketplace_sync_after LIMIT 10`
  );
}

export async function finishMarketplaceImageUpdate(productId: string, version: string, retry: boolean) {
  await query(
    `UPDATE sold_image_state
        SET marketplace_sync_after = CASE WHEN $3 THEN now() + interval '5 minutes' ELSE NULL END
      WHERE shopify_product_id = $1 AND marketplace_sync_after = $2::timestamptz`,
    [productId, version, retry]
  );
}

interface StateRow {
  shopify_product_id: string;
  original_image_id: string | null;
  original_image_src: string | null;
  sold_image_id: string | null;
  sold_image_src: string | null;
  status: string;
  out_of_stock_detected_at: string | null;
  apply_after: string | null;
  applied_at: string | null;
  restored_at: string | null;
  last_error: string | null;
}

function fromRow(row: StateRow): SoldImageState {
  return {
    shopifyProductId: row.shopify_product_id,
    originalImageId: row.original_image_id,
    originalImageSrc: row.original_image_src,
    soldImageId: row.sold_image_id,
    soldImageSrc: row.sold_image_src,
    status: row.status as SoldImageStatus,
    outOfStockDetectedAt: row.out_of_stock_detected_at,
    applyAfter: row.apply_after,
    appliedAt: row.applied_at,
    restoredAt: row.restored_at,
    lastError: row.last_error,
  };
}

export async function getSoldImageState(shopifyProductId: string): Promise<SoldImageState | null> {
  const rows = await query<StateRow>("SELECT * FROM sold_image_state WHERE shopify_product_id = $1", [shopifyProductId]);
  return rows[0] ? fromRow(rows[0]) : null;
}

export async function getDueStates(now = new Date()): Promise<SoldImageState[]> {
  const rows = await query<StateRow>(
    "SELECT * FROM sold_image_state WHERE status IN ('pending', 'restoring') AND (apply_after IS NULL OR apply_after <= $1)",
    [now.toISOString()]
  );
  return rows.map(fromRow);
}

/** Marks a product as newly out-of-stock, pending the overlay job. No-op if it's already pending/applied/restoring — never re-schedule a duplicate. */
export async function markPending(shopifyProductId: string, applyAfter: Date): Promise<void> {
  await query(
    `INSERT INTO sold_image_state (shopify_product_id, status, out_of_stock_detected_at, apply_after)
     VALUES ($1, 'pending', now(), $2)
     ON CONFLICT (shopify_product_id) DO UPDATE SET
       status = 'pending', out_of_stock_detected_at = now(), apply_after = $2, last_error = NULL, updated_at = now()
     WHERE sold_image_state.status IN ('none', 'restored', 'error') AND sold_image_state.sold_image_id IS NULL`,
    [shopifyProductId, applyAfter.toISOString()]
  );
}

/**
 * Atomically claims a product for processApply — only the caller that
 * actually flips 'pending' -> 'applying' may proceed. Shopify commonly
 * delivers products/update more than once in quick succession, and
 * processProductNow can also race the cron's runDueSoldImageJobs; without
 * this, two near-simultaneous callers both read status 'pending' before
 * either finishes, and each independently uploads its own "verkocht-*"
 * image — confirmed live (a product ended up with two sold-overlay
 * uploads, one auto-renamed by Shopify over a filename collision).
 */
export async function claimForApply(shopifyProductId: string): Promise<boolean> {
  const rows = await query<{ shopify_product_id: string }>(
    `UPDATE sold_image_state SET status = 'applying', updated_at = now()
     WHERE shopify_product_id = $1 AND status = 'pending'
     RETURNING shopify_product_id`,
    [shopifyProductId]
  );
  return rows.length > 0;
}

/**
 * A row claimed into 'applying'/'restoring_now' but never resolved (the
 * process died mid-flight — a deploy restart, an uncaught crash) is stuck
 * forever: getDueStates() only selects 'pending'/'restoring', so nothing
 * ever picks it up again. Falls back to the pre-claim status once a claim
 * is older than this, so the next cron run retries it instead. 5 minutes
 * is generous — a normal apply/restore finishes in under 2 seconds.
 */
const STALE_CLAIM_MINUTES = 5;

export async function reclaimStaleClaims(): Promise<{ applying: string[]; restoring: string[] }> {
  const applying = await query<{ shopify_product_id: string }>(
    `UPDATE sold_image_state SET status = 'pending', apply_after = now(),
       last_error = 'Vastgelopen verwerking (opnieuw geprobeerd)', updated_at = now()
     WHERE status = 'applying' AND updated_at < now() - make_interval(mins => $1)
     RETURNING shopify_product_id`,
    [STALE_CLAIM_MINUTES]
  );
  const restoring = await query<{ shopify_product_id: string }>(
    `UPDATE sold_image_state SET status = 'restoring', apply_after = now(),
       last_error = 'Vastgelopen verwerking (opnieuw geprobeerd)', updated_at = now()
     WHERE status = 'restoring_now' AND updated_at < now() - make_interval(mins => $1)
     RETURNING shopify_product_id`,
    [STALE_CLAIM_MINUTES]
  );
  return { applying: applying.map((r) => r.shopify_product_id), restoring: restoring.map((r) => r.shopify_product_id) };
}

/** Same race protection as claimForApply, for the restore path ('restoring' -> 'restoring_now'). */
export async function claimForRestore(shopifyProductId: string): Promise<boolean> {
  const rows = await query<{ shopify_product_id: string }>(
    `UPDATE sold_image_state SET status = 'restoring_now', updated_at = now()
     WHERE shopify_product_id = $1 AND status = 'restoring' AND (apply_after IS NULL OR apply_after <= now())
     RETURNING shopify_product_id`,
    [shopifyProductId]
  );
  return rows.length > 0;
}

/** Marks a product as back in stock, pending restoration of the original image. No-op unless it's currently applied. */
export async function markRestoring(shopifyProductId: string): Promise<void> {
  await query(
    `UPDATE sold_image_state SET status = 'restoring', apply_after = NULL, last_error = NULL, updated_at = now()
     WHERE shopify_product_id = $1 AND status IN ('applied', 'error') AND sold_image_id IS NOT NULL`,
    [shopifyProductId]
  );
}

export async function markApplied(shopifyProductId: string, originalImageId: string, originalImageSrc: string, soldImageId: string, soldImageSrc: string): Promise<void> {
  await ensureMarketplaceSchema();
  await query(
    `UPDATE sold_image_state SET
       status = 'applied', original_image_id = $2, original_image_src = $3,
       sold_image_id = $4, sold_image_src = $5, applied_at = now(), marketplace_sync_after = clock_timestamp(), last_error = NULL, updated_at = now()
     WHERE shopify_product_id = $1`,
    [shopifyProductId, originalImageId, originalImageSrc, soldImageId, soldImageSrc]
  );
}

export async function getProductsWithSoldImages(): Promise<string[]> {
  const rows = await query<{ shopify_product_id: string }>(
    "SELECT shopify_product_id FROM sold_image_state WHERE status IN ('applied', 'error') AND sold_image_id IS NOT NULL"
  );
  return rows.map((row) => row.shopify_product_id);
}

export async function deferSoldImageRestore(shopifyProductId: string, message: string): Promise<void> {
  await query(
    `UPDATE sold_image_state
        SET status = 'restoring', apply_after = now() + interval '5 minutes', last_error = $2, updated_at = now()
      WHERE shopify_product_id = $1 AND status = 'restoring_now'`,
    [shopifyProductId, message]
  );
}

export async function cancelSoldImageRestore(shopifyProductId: string): Promise<void> {
  await query(
    `UPDATE sold_image_state SET status = 'applied', apply_after = NULL, updated_at = now()
      WHERE shopify_product_id = $1 AND status = 'restoring_now'`,
    [shopifyProductId]
  );
}

export async function markRestored(shopifyProductId: string, coverUrl: string): Promise<void> {
  await ensureMarketplaceSchema();
  await query(
    `UPDATE sold_image_state SET
       status = 'restored', original_image_src = $2, sold_image_id = NULL, sold_image_src = NULL, restored_at = now(), marketplace_sync_after = clock_timestamp(), last_error = NULL, updated_at = now()
     WHERE shopify_product_id = $1`,
    [shopifyProductId, coverUrl]
  );
}

export async function markError(shopifyProductId: string, message: string): Promise<void> {
  await query(
    `UPDATE sold_image_state SET status = 'error', last_error = $2, updated_at = now() WHERE shopify_product_id = $1`,
    [shopifyProductId, message]
  );
}
