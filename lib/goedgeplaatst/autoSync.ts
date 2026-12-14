import { getShopifyListingData, type ShopifyListingData } from "../shopify/client";
import { buildProductPreview } from "../marktplaats/orchestrator";
import { resolveGoedgeplaatstCategoryId } from "./categoryMap";
import { createConceptAd, publishAdToMarktplaats, syncOnlineMarktplaatsCover } from "./service";
import { getGoedgeplaatstConfig } from "./config";
import { logGoedgeplaatstSync } from "./logging";
import { query } from "../db";

// Per-product mutex: Shopify commonly fires products/create AND
// products/update (or several products/update) within the same second for
// one product (e.g. the create-then-add-photos flow). Two overlapping
// calls for the SAME product both read goedgeplaatst_product_link before
// either had written its row, so both concluded "no ad yet" and both
// POSTed — GoedGeplaatst's externalAdId folded that into one ad, but the
// image step ran twice as two ADDs instead of one ADD + one REPLACE,
// leaving a stale duplicate photo behind (confirmed live on a MacBook test
// ad). Serializing per shopifyProductId — safe because this runs as one
// long-lived Node process (Dockerfile/entrypoint.sh), never multiple
// serverless instances — makes the second call see the first's finished
// DB write and take the already-linked/force-resync path instead.
const productLocks = new Map<string, Promise<void>>();

async function withProductLock<T>(shopifyProductId: string, fn: () => Promise<T>): Promise<T> {
  const previous = productLocks.get(shopifyProductId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => gate);
  productLocks.set(shopifyProductId, queued);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (productLocks.get(shopifyProductId) === queued) {
      productLocks.delete(shopifyProductId);
    }
  }
}

export function syncSoldImageToMarktplaats(productId: string, coverUrl: string): Promise<void> {
  return withProductLock(productId, () => syncOnlineMarktplaatsCover(productId, coverUrl));
}

interface AutoSyncOptions {
  forceImageResync?: boolean;
  listingData?: ShopifyListingData;
  /** See CreateConceptAdParams.skipImages — forwarded through untouched. */
  skipImages?: boolean;
}

/**
 * Automatically saves a new Shopify product as a GoedGeplaatst concept ad
 * — called from app/api/webhooks/products-create/route.ts so this happens
 * the moment a product is added, instead of someone having to open the
 * admin panel and click the button by hand.
 *
 * Deliberately mirrors the SAME constraints as the manual button and the
 * rest of this integration:
 *  - status is "concept" by default, and only ever becomes "active" (the
 *    GoedGeplaatst-dashboard-visible counterpart of what the publish call
 *    below already does on Marktplaats) when GOEDGEPLAATST_ALLOW_PUBLISH is
 *    explicitly true — see lib/goedgeplaatst/config.ts's
 *    assertConceptStatusOnly/assertEndpointAllowed hard guards. With the
 *    flag off, this still can never publish anything or create a cost.
 *  - idempotent via the existing shopify:<productId> link key — a retried
 *    webhook delivery (Shopify does retry) reuses the existing ad instead
 *    of creating a duplicate, exactly like clicking the button twice would.
 *  - best-effort: a product type with no GoedGeplaatst category mapping, a
 *    failed validation, or an API error is logged and swallowed here —
 *    never breaks the webhook response the rest of the route depends on.
 *
 * `forceImageResync`: when true and the product is already linked, pushes
 * the CURRENT Shopify image set to GoedGeplaatst via createConceptAd's
 * force path (POST /images/, replacing rather than adding) instead of the
 * normal no-op-on-already-linked short circuit. Used by the webhook handler
 * right after watermarkProductImages actually changed something on an
 * already-synced product — otherwise a product's GoedGeplaatst ad would
 * keep showing its pre-watermark photos forever, since nothing else ever
 * re-visits an already-linked product's images.
 *
 * AUTO-PUBLISH (opt-in, per owner decision): right after the concept is
 * created/updated, this also calls publishAdToMarktplaats — but only when
 * GOEDGEPLAATST_ALLOW_PUBLISH=true. With that flag off (the default), this
 * is a pure no-op and behaviour is unchanged (concept-only, exactly as
 * before). Flipping the flag on is what turns this into "straight to
 * Marktplaats, no concept step" without any further code change. Re-calling
 * publish for an already-published ad (e.g. a retried webhook, or a force
 * image resync on an older ad) is expected to be safe/idempotent on
 * GoedGeplaatst's side, same assumption the manual publish button already
 * relies on; a publish failure here is logged and swallowed, same as every
 * other step in this best-effort sync — it never breaks the webhook.
 */
export async function autoCreateGoedgeplaatstConceptAd(shopifyProductId: string, options?: AutoSyncOptions): Promise<void> {
  if (process.env.GOEDGEPLAATST_AUTO_SYNC_ENABLED === "false") return;
  return withProductLock(shopifyProductId, () => runAutoCreateGoedgeplaatstConceptAd(shopifyProductId, options));
}

/**
 * Keeps an already-linked GoedGeplaatst ad fully in sync with its Shopify
 * product — title, price, description AND every attribute (RAM, color,
 * condition, storage, ...) — whenever a products/update webhook fires but
 * no photo actually changed (a photo change already gets a full resync via
 * the forceImageResync path below). Was previously three separate narrow
 * syncs (condition/title/price only) — confirmed live: a product's RAM
 * correction and VAT-note text change in the Shopify description never
 * reached the Marktplaats ad, because neither is title or price. A full
 * force-resync (skipping only the image upload, since nothing about the
 * photos changed) rebuilds and compares against the live ad first — PUTting
 * and re-publishing only when something actually differs (skipIfUnchanged;
 * see adContentUnchanged()'s own comment for why this check exists at all:
 * republishing unconditionally drained the GoedGeplaatst account's wallet
 * budget within hours once this ran on a timer for every linked product —
 * see reconcileGoedgeplaatstListings below) — superseding syncConceptTitle/
 * Price/syncPublishedAdCondition for this path (still used standalone by
 * the GoedGeplaatst admin UI).
 */
export async function autoSyncGoedgeplaatstListing(listingData: ShopifyListingData): Promise<void> {
  if (process.env.GOEDGEPLAATST_AUTO_SYNC_ENABLED === "false") return;
  const shopifyProductId = String(listingData.product.id);
  await withProductLock(shopifyProductId, () =>
    runAutoCreateGoedgeplaatstConceptAd(shopifyProductId, { forceImageResync: true, skipImages: true, listingData })
  );
}

/**
 * Safety net for autoSyncGoedgeplaatstListing: it only ever runs as a side
 * effect of a products/update webhook, best-effort and un-retried — a
 * webhook delivery that never arrives, or that crashes before reaching that
 * code (e.g. during a Shopify API rate-limit storm elsewhere in the same
 * handler), leaves the live ad silently stuck on stale content forever,
 * with nothing else ever re-visiting it (confirmed live: a title correction
 * made during one such storm never reached GoedGeplaatst, and separately, a
 * RAM/description edit never reached it at all since only title/price were
 * synced at the time). Re-checks every production/non-mock concept link
 * against the product's CURRENT Shopify data every 10 minutes (see
 * server.js's scheduler) — one GoedGeplaatst GET per linked product each
 * run (bounded to the ~90 linked products), but a PUT/republish only for
 * the rare product that actually drifted since the last run, via
 * autoSyncGoedgeplaatstListing's skipIfUnchanged check. A full
 * republish-everything pass here (the first version of this function,
 * 2026-12-14) drained the GoedGeplaatst account's wallet budget within
 * hours — every run re-published every linked ad regardless of whether
 * its Shopify product had changed at all.
 */
export async function reconcileGoedgeplaatstListings(): Promise<{ checked: number; errors: number }> {
  if (process.env.GOEDGEPLAATST_AUTO_SYNC_ENABLED === "false") return { checked: 0, errors: 0 };
  const config = getGoedgeplaatstConfig();
  const rows = await query<{ shopify_product_id: string }>(
    `SELECT shopify_product_id FROM goedgeplaatst_product_link
      WHERE environment = $1 AND mock = false AND concept_status = 'concept' AND shopify_product_id IS NOT NULL`,
    [config.environment]
  );

  let errors = 0;
  for (const { shopify_product_id: productId } of rows) {
    try {
      const listingData = await getShopifyListingData(productId);
      await autoSyncGoedgeplaatstListing(listingData);
    } catch (error) {
      errors++;
      await logGoedgeplaatstSync({
        linkKey: `shopify:${productId}`,
        shopifyProductId: productId,
        action: "reconcile_listing_error",
        result: "error",
        message: error instanceof Error ? error.message : String(error),
      }).catch(() => {});
    }
  }
  return { checked: rows.length, errors };
}

async function runAutoCreateGoedgeplaatstConceptAd(shopifyProductId: string, options?: AutoSyncOptions): Promise<void> {
  try {
    const preview = await buildProductPreview(shopifyProductId, options?.listingData);
    if (preview.shopifyStatus !== "active") return;

    const categoryId = resolveGoedgeplaatstCategoryId(preview.productType);
    if (categoryId === null) {
      // Not an error — plenty of product types simply have no GoedGeplaatst
      // mapping (yet). Nothing to log here, this is the expected path for
      // anything outside the known Apple product types.
      return;
    }

    if (!preview.validation.publishable) {
      // Was a generic one-liner — gaf geen enkel aanknopingspunt waarom een
      // product keer op keer werd overgeslagen (confirmed live: 77 identieke
      // meldingen voor hetzelfde product over 25 minuten, zonder dat uit de
      // log af te leiden viel welk veld het was). De losse failing checks
      // zijn er al (preview.validation.checks), nu ook daadwerkelijk gelogd.
      const failing = preview.validation.checks.filter((c) => c.status === "error").map((c) => `${c.label}: ${c.detail ?? "ontbreekt"}`);
      await logGoedgeplaatstSync({
        linkKey: `shopify:${shopifyProductId}`,
        shopifyProductId,
        action: "auto_create_concept_ad",
        result: "error",
        message: `Validatie niet publiceerbaar — automatische GoedGeplaatst-concept overgeslagen. ${failing.join(" | ")}`,
      });
      return;
    }

    const linkKey = `shopify:${shopifyProductId}`;
    // skipIfUnchanged only on the content-only resync path (skipImages),
    // never on a genuine image resync or the manual "opnieuw posten"
    // button — those should always go through for real. See
    // adContentUnchanged()'s comment for why this check exists at all.
    const result = await createConceptAd({
      linkKey, shopifyProductId, categoryId, preview,
      force: options?.forceImageResync, skipImages: options?.skipImages, skipIfUnchanged: options?.skipImages,
    });

    // Nothing differed from the live ad — skip the log line and, crucially,
    // the republish below. Keeps a periodic reconciliation pass silent and
    // free in the steady state instead of re-publishing (a paid action)
    // every linked ad on every run regardless of whether anything changed.
    if (!result.changed) return;

    await logGoedgeplaatstSync({
      linkKey,
      shopifyProductId,
      goedgeplaatstAdId: result.adId,
      action: !options?.forceImageResync ? "auto_create_concept_ad" : options?.skipImages ? "auto_resync_content" : "auto_resync_images",
      result: "ok",
      message: result.reused ? "Al gekoppeld — bestaand concept hergebruikt." : `Concept automatisch aangemaakt${result.mock ? " (mock)" : ""}.`,
    });

    if (getGoedgeplaatstConfig().allowPublish) {
      try {
        await publishAdToMarktplaats(result.adId);
        await logGoedgeplaatstSync({
          linkKey,
          shopifyProductId,
          goedgeplaatstAdId: result.adId,
          action: "auto_publish_ad",
          result: "ok",
          message: `Automatisch gepubliceerd naar Marktplaats${result.mock ? " (mock)" : ""}.`,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await logGoedgeplaatstSync({
          linkKey,
          shopifyProductId,
          goedgeplaatstAdId: result.adId,
          action: "auto_publish_ad",
          result: "error",
          message,
        }).catch(() => {});
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logGoedgeplaatstSync({
      linkKey: `shopify:${shopifyProductId}`,
      shopifyProductId,
      action: "auto_create_concept_ad",
      result: "error",
      message,
    }).catch(() => {});
  }
}
