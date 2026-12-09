// Orchestrates the "sold" overlay feature: fetches the product from
// Shopify, generates the overlay image, and writes back to Shopify — never
// touching the original image until the new one is generated and uploaded
// successfully. All state transitions go through stateService so retries
// stay idempotent.
import { getProduct, addProductImage, setImagePosition, deleteProductImage } from "../shopify/client";
import { getSoldImageSettings } from "./settingsService";
import { getDueStates, getDueMarketplaceImageUpdates, finishMarketplaceImageUpdate, getSoldImageState, markApplied, markError, markRestored, claimForApply, claimForRestore } from "./stateService";
import { isSoldOut } from "./detectSoldOut";
import { applySoldOverlay } from "./overlay";
import { logSync } from "../logging";
import { syncSoldImageToMarktplaats } from "../goedgeplaatst/autoSync";
import { getGoedgeplaatstConfig } from "../goedgeplaatst/config";
import { SoldImageState } from "./types";

async function fetchImageBuffer(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Kon originele afbeelding niet ophalen (${res.status}).`);
  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function processApply(state: SoldImageState): Promise<void> {
  const productId = state.shopifyProductId;
  const settings = await getSoldImageSettings();

  if (settings.mode !== "auto") {
    await logSync({ shopifyProductId: productId, action: "sold_image_skipped", message: "mode=none" });
    return;
  }

  const product = await getProduct(productId);

  // Defensive re-check: don't apply a sticker to a product that got restocked
  // between the webhook firing and this job running.
  if (!isSoldOut(product)) {
    await logSync({ shopifyProductId: productId, action: "sold_image_skipped", message: "product weer op voorraad" });
    return;
  }

  const originalImage = product.images[0];
  if (!originalImage) {
    await markError(productId, "Product heeft geen productfoto's.");
    await logSync({ shopifyProductId: productId, action: "sold_image_error", message: "geen productfoto's" });
    return;
  }

  const originalBuffer = await fetchImageBuffer(originalImage.src);
  const soldBuffer = await applySoldOverlay(originalBuffer, settings);
  const soldImage = await addProductImage(productId, soldBuffer, `verkocht-${originalImage.id}.jpg`);

  // Only reorder once the new image exists — a failure above never touches the original.
  await setImagePosition(productId, soldImage.id, 1);

  await markApplied(productId, String(originalImage.id), originalImage.src, String(soldImage.id), soldImage.src);
  await logSync({
    shopifyProductId: productId,
    action: "sold_image_applied",
    message: `original=${originalImage.id} sold=${soldImage.id}`,
  });
}

async function processRestore(state: SoldImageState): Promise<void> {
  const productId = state.shopifyProductId;

  if (state.originalImageId) {
    await setImagePosition(productId, Number(state.originalImageId), 1);
  }
  if (state.soldImageId) {
    // The generated image is derived, not original data — safe to remove once restored.
    await deleteProductImage(productId, Number(state.soldImageId));
  }

  await markRestored(productId);
  await logSync({
    shopifyProductId: productId,
    action: "sold_image_restored",
    message: `original=${state.originalImageId}`,
  });
}

async function processOne(state: SoldImageState): Promise<void> {
  try {
    if (state.status === "pending") {
      // Atomic claim — see claimForApply's own comment. A concurrent
      // caller that loses the claim simply returns, leaving the winner
      // to do the actual upload+reposition work exactly once.
      if (!(await claimForApply(state.shopifyProductId))) return;
      await processApply(state);
    } else if (state.status === "restoring") {
      if (!(await claimForRestore(state.shopifyProductId))) return;
      await processRestore(state);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markError(state.shopifyProductId, message);
    await logSync({ shopifyProductId: state.shopifyProductId, action: "sold_image_error", message });
    throw err;
  }
}

let currentRun: Promise<{ processed: number; errors: number }> | undefined;

export function runDueSoldImageJobs() {
  currentRun ??= processDueSoldImageJobs().finally(() => { currentRun = undefined; });
  return currentRun;
}

async function processDueSoldImageJobs(): Promise<{ processed: number; errors: number }> {
  const due = await getDueStates();
  let errors = 0;
  for (const state of due) {
    try {
      await processOne(state);
    } catch {
      errors++;
    }
  }

  const config = getGoedgeplaatstConfig();
  if (!config.hasApiKey || !config.allowPublish || process.env.GOEDGEPLAATST_AUTO_SYNC_ENABLED === "false") {
    return { processed: due.length, errors };
  }

  const updates = await getDueMarketplaceImageUpdates();
  for (const update of updates) {
    const { shopify_product_id: productId, cover_url: coverUrl, sync_after: version } = update;
    try {
      await syncSoldImageToMarktplaats(productId, coverUrl);
      await finishMarketplaceImageUpdate(productId, version, false);
    } catch (error) {
      errors++;
      await finishMarketplaceImageUpdate(productId, version, true);
      await logSync({ shopifyProductId: productId, action: "sold_image_marketplace_error", message: String(error) }).catch(() => {});
    }
  }
  return { processed: due.length + updates.length, errors };
}

/**
 * Called directly from the webhook for the "direct" (0-hour delay) and
 * restore cases so those don't have to wait for the once-a-day cron
 * (Vercel Hobby plan only allows daily cron schedules). Silently does
 * nothing if the product isn't actually due yet (e.g. a configured delay) —
 * the daily cron remains the fallback for that case.
 *
 */
export async function processProductNow(productId: string): Promise<void> {
  const state = await getSoldImageState(productId);
  if (!state) return;
  if (state.status === "pending" && state.applyAfter && new Date(state.applyAfter) > new Date()) return;
  await processOne(state);
}
