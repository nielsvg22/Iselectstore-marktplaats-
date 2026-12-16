// Shopify webhook: products/update. Detects the "sold out" / "back in
// stock" transition, schedules the sold-image job, and — for the "direct"
// (0-hour delay) and restore cases — processes it right away rather than
// waiting for the once-a-day cron fallback (Vercel Hobby plan only allows
// daily cron schedules, so cron alone can't do "direct").
//
// Deliberately ignores the webhook body's own variant data beyond the
// product id: webhook subscriptions created via the REST Admin API inherit
// whatever API version that admin token's app currently defaults to (in
// practice, whatever Shopify's newest stable version is at delivery time),
// which can differ from SHOPIFY_API_VERSION and shape the payload
// differently. Re-fetching the product through our own known-good REST
// client sidesteps that entirely.
import { NextRequest, NextResponse } from "next/server";
import { verifyShopifyWebhookHmac } from "@/lib/soldImage/webhookAuth";
import { isSoldOut, isBackInStock } from "@/lib/soldImage/detectSoldOut";
import { getSoldImageState, markPending, markRestoring } from "@/lib/soldImage/stateService";
import { getSoldImageSettings } from "@/lib/soldImage/settingsService";
import { processProductNow } from "@/lib/soldImage/soldImageService";
import { watermarkProductImages } from "@/lib/watermark/watermarkService";
import { getShopifyListingData, hasPositiveInventory } from "@/lib/shopify/client";
import { isLinkedWoocommerceProduct } from "@/lib/woocommerce/productLink";
import { logSync } from "@/lib/logging";
import { syncDescriptionNumbers } from "@/services/shopify/syncDescriptionNumbers";
import { updateLifecycleState } from "@/services/catalog/lifecycleService";
import { checkProductObjectAndNotify } from "@/services/inventory/notificationService";
import { autoCreateGoedgeplaatstConceptAd, autoSyncGoedgeplaatstListing } from "@/lib/goedgeplaatst/autoSync";
import { getLinkForShopifyProduct } from "@/lib/goedgeplaatst/service";
import { autoPostProductToInstagram } from "@/lib/instagram/autoSync";
import { autoPostProductToTiktok } from "@/lib/tiktok/autoSync";
import { autoPostProductToFacebook } from "@/lib/facebook/autoSync";
import { autoSyncCatalogCondition } from "@/lib/catalog/autoSync";
import { autoFillMissingFieldsFromPhotos } from "@/lib/ai/autoFillFromPhotos";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const rawBody = await req.text();

  if (!secret || !verifyShopifyWebhookHmac(rawBody, req.headers.get("x-shopify-hmac-sha256"), secret)) {
    return NextResponse.json({ error: "Ongeldige webhook-handtekening." }, { status: 401 });
  }

  let payload: { id: number };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Ongeldige payload." }, { status: 400 });
  }

  const productId = String(payload.id);
  const testProductId = process.env.SHOPIFY_PRODUCT_WEBHOOK_TEST_ID;
  const testUntil = Date.parse(process.env.SHOPIFY_PRODUCT_WEBHOOK_TEST_UNTIL ?? "");
  if (testProductId && Date.now() < testUntil && productId !== testProductId) {
    return NextResponse.json({ error: "Productverwerking tijdelijk gepauzeerd voor een integratietest." }, { status: 503 });
  }

  const [listingData, existing] = await Promise.all([getShopifyListingData(productId), getSoldImageState(productId)]);
  const { product, customFields } = listingData;
  await syncDescriptionNumbers(listingData).catch((error: unknown) =>
    logSync({ shopifyProductId: productId, action: "description_metafields_error", message: String(error) }).catch(() => {})
  );


  // Imported via lib/woocommerce/sync.ts (BestBuyPhone.nl one-way sync) —
  // explicitly excluded from GoedGeplaatst/Instagram/TikTok/Facebook
  // auto-publish, including on every re-sync update this webhook also
  // fires for (see that module's own header comment). Every other
  // automation below still runs the same as for any other product.
  //
  // Deliberately checked via the DB link (woocommerce_product_link), never
  // the customFields[WOOCOMMERCE_SOURCE_KEY] metafield alone — Shopify
  // copies metafields on duplication, and Twan/Niels commonly duplicate a
  // product through Shopify's own native "Dupliceren" screen rather than
  // this app's extension. Confirmed live: 24 of the 50 most recently
  // created products carried a copied source=bestbuyphone metafield with no
  // matching woocommerce_product_link row, silently suppressing their
  // Instagram/TikTok/Facebook/AI auto-fill for weeks. Our own app's
  // duplicate-product flow already clears this metafield after copying
  // (lib/shopify/client.ts), but can't intercept Shopify's native duplicate
  // action — the DB link is the one source nothing can accidentally copy.
  const isWoocommerceImport = await isLinkedWoocommerceProduct(productId);

  if (isSoldOut(product)) {
    // Only schedule if this product isn't already pending/applied — markPending
    // itself is a no-op in that case too, this just avoids a redundant log line.
    if (!existing || existing.status === "none" || existing.status === "restored" || (existing.status === "error" && !existing.soldImageId)) {
      const settings = await getSoldImageSettings();
      const applyAfter = new Date(Date.now() + settings.delayHours * 60 * 60 * 1000);
      await markPending(productId, applyAfter);
      await logSync({ shopifyProductId: productId, action: "sold_image_scheduled", message: `applyAfter=${applyAfter.toISOString()}` });
    }
  } else if (isBackInStock(product) && existing?.soldImageId && (existing.status === "applied" || existing.status === "error")) {
    await markRestoring(productId);
    await logSync({ shopifyProductId: productId, action: "sold_image_restore_scheduled" });
  }

  // Best-effort inline processing (delay=0 / restore). Never let this fail
  // the webhook response — the daily cron picks up anything left pending.
  // Errors are already logged inside processProductNow/soldImageService.
  await processProductNow(productId).catch(() => {});

  // Watermark any photo that was added/changed since the last delivery.
  // Runs before the GoedGeplaatst concept-ad sync below so that sync picks
  // up watermarked images, not pre-watermark originals. Idempotent (skips
  // already-watermarked image ids) and never fails the webhook — errors are
  // logged per-image inside watermarkProductImages.
  const watermarkResult = await watermarkProductImages(productId, product).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    logSync({ shopifyProductId: productId, action: "watermark_error", message }).catch(() => {});
    return null;
  });

  // Update sold_at / lifecycle state. Errors are logged but never fail the webhook.
  await updateLifecycleState(product).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    logSync({ shopifyProductId: productId, action: "lifecycle_update_error", message }).catch(() => {});
  });

  // Keep the Google Shopping + Meta catalog condition attribute in sync —
  // cheap to just re-set on every update (e.g. if a product's type is ever
  // corrected). See lib/catalog/condition.ts for why this is always
  // new/used, never "refurbished".
  await autoSyncCatalogCondition(
    productId,
    product.product_type,
    product.variants.map((v) => v.id)
  ).catch(() => {
    /* autoSyncCatalogCondition already logs its own failures */
  });

  // Covers the common "create-then-add-photos" flow, and a product edited
  // straight through Shopify's own native screens (no app extension
  // involved): runs the same AI photo recognition the quick-create/
  // product-details panels offer manually, filling in only fields that are
  // still empty — title/manually-typed values always win, see that
  // module's header comment. Own natural idempotency (a field drops out of
  // the "missing" set once filled) means this is a cheap no-op once the
  // product is complete. Not awaited, same reasoning as the social/
  // GoedGeplaatst calls below — an image download + vision-API round trip
  // is too slow to hold up this webhook response.
  if (!isWoocommerceImport) {
    autoFillMissingFieldsFromPhotos(productId, product).catch(() => {
      /* autoFillMissingFieldsFromPhotos already logs its own failures */
    });
  }

  // If the product is back in stock, notify matching subscriptions inline.
  if (isBackInStock(product)) {
    await checkProductObjectAndNotify(product).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      logSync({ shopifyProductId: productId, action: "inventory_notification_error", message }).catch(() => {});
    });
  }

  // Retries the GoedGeplaatst auto-concept for a product that was skipped
  // on products/create (e.g. no photos yet at that point — a common
  // Shopify flow is create-then-add-photos). createConceptAd() is
  // idempotent on the shopify:<id> link key, so this only ever does
  // something when there is NOT already a successful concept — an update
  // on an already-linked product is a cheap no-op DB read, nothing more...
  // UNLESS this delivery's watermarking above actually changed a photo, in
  // which case the already-linked ad is still showing a stale, pre-
  // watermark image forever otherwise (nothing else ever re-visits an
  // already-linked product) — that case forces a real image resync.
  if (hasPositiveInventory(product)) {
    // Gated on GOEDGEPLAATST_AUTO_SYNC_ENABLED (default true) so this can be
    // switched off temporarily — e.g. during a bulk edit expected to touch
    // every product (like a one-off margin/btw field flip) — without that
    // edit's own products/update webhooks silently creating/republishing
    // GoedGeplaatst ads for every one of them.
    if (product.status === "active" && !isWoocommerceImport && process.env.GOEDGEPLAATST_AUTO_SYNC_ENABLED !== "false") {
      const existingLink = await getLinkForShopifyProduct(productId).catch(() => null);
      // concept_status="error" rows store goedgeplaatst_ad_id="0" as a
      // placeholder (truthy string!) — only a genuinely succeeded concept
      // should skip the retry, otherwise a past failure (e.g. missing photos,
      // an invalid model name) would block every future retry forever.
      const hasSucceededBefore = existingLink?.concept_status === "concept" && Number(existingLink.goedgeplaatst_ad_id) > 0;
      // Deliberately NOT awaited — see the matching comment in
      // products-create/route.ts. Shopify fires products/update repeatedly
      // within seconds during an interactive edit (confirmed live: 6 deliveries
      // in 13s for one product); awaiting this here held up each delivery's
      // response long enough to trigger Shopify's own webhook retry, stacking
      // duplicate work on top and tipping the account over its Admin API rate
      // limit (429 "Exceeded 2 calls per second").
      if (!hasSucceededBefore) {
        const imagesUnchanged = watermarkResult?.processed === 0 && watermarkResult.errors === 0
          && existing?.status !== "pending" && existing?.status !== "applied" && existing?.status !== "restoring";
        autoCreateGoedgeplaatstConceptAd(productId, { listingData: imagesUnchanged ? listingData : undefined }).catch(() => {
          /* autoCreateGoedgeplaatstConceptAd already logs its own failures */
        });
      } else if (watermarkResult && watermarkResult.processed > 0) {
        autoCreateGoedgeplaatstConceptAd(productId, { forceImageResync: true }).catch(() => {
          /* autoCreateGoedgeplaatstConceptAd already logs its own failures */
        });
      } else {
        autoSyncGoedgeplaatstListing(listingData).catch(() => {
          /* autoSyncGoedgeplaatstListing already logs its own failures */
        });
      }
    }

    // Gated on SOCIAL_AUTO_POST_ENABLED (default true), same flag and same
    // reasoning as in products-create/route.ts — lets these be switched off
    // temporarily without touching the GoedGeplaatst/inventory/lifecycle
    // logic above.
    if (process.env.SOCIAL_AUTO_POST_ENABLED !== "false") {
      // Covers the common create-then-add-photos flow: products-create fired
      // with zero images (so autoPostProductToInstagram skipped), the photos
      // landed in this update. Own idempotency guard (instagram_post table)
      // means this is a cheap no-op on every later update once posted.
      // UNLIKE TikTok/Facebook below, deliberately NOT gated on
      // isWoocommerceImport (explicit 2026-12-14 decision) — a product still
      // managed by the old BestBuyPhone.nl webshop gets promoted on Instagram
      // the same as any other product; only the marketplace listings and the
      // other social channels stay excluded. Deliberately NOT awaited — see
      // the matching comment in app/api/webhooks/products-create/route.ts for
      // why (the function's own grace-period delay must not hold up this
      // webhook response).
      autoPostProductToInstagram(productId, product.created_at).catch(() => {
        /* autoPostProductToInstagram already logs its own failures */
      });

      if (!isWoocommerceImport) {
        // Same create-then-add-photos coverage as above, for TikTok — own
        // idempotency guard (tiktok_post table) means this is a cheap no-op on
        // every later update once posted. Also not awaited, same reason.
        autoPostProductToTiktok(productId).catch(() => {
          /* autoPostProductToTiktok already logs its own failures */
        });

        // Same create-then-add-photos coverage as above, for the Facebook
        // Page — own idempotency guard (facebook_post table) means this is a
        // cheap no-op on every later update once posted. Also not awaited,
        // same reason.
        autoPostProductToFacebook(productId).catch(() => {
          /* autoPostProductToFacebook already logs its own failures */
        });
      }
    }
  }

  return NextResponse.json({ ok: true });
}
