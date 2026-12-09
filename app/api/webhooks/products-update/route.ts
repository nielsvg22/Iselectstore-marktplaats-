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
import { WOOCOMMERCE_SOURCE_KEY, WOOCOMMERCE_SOURCE_VALUE } from "@/lib/woocommerce/config";
import { logSync } from "@/lib/logging";
import { syncDescriptionNumbers } from "@/services/shopify/syncDescriptionNumbers";
import { updateLifecycleState } from "@/services/catalog/lifecycleService";
import { checkProductObjectAndNotify } from "@/services/inventory/notificationService";
import { autoCreateGoedgeplaatstConceptAd, autoSyncGoedgeplaatstTitle } from "@/lib/goedgeplaatst/autoSync";
import { getLinkForShopifyProduct } from "@/lib/goedgeplaatst/service";
import { autoPostProductToInstagram } from "@/lib/instagram/autoSync";
import { autoPostProductToTiktok } from "@/lib/tiktok/autoSync";
import { autoPostProductToFacebook } from "@/lib/facebook/autoSync";
import { autoSyncCatalogCondition } from "@/lib/catalog/autoSync";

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
  const isWoocommerceImport = customFields[WOOCOMMERCE_SOURCE_KEY] === WOOCOMMERCE_SOURCE_VALUE;

  if (isSoldOut(product)) {
    // Only schedule if this product isn't already pending/applied — markPending
    // itself is a no-op in that case too, this just avoids a redundant log line.
    if (!existing || existing.status === "none" || existing.status === "restored" || existing.status === "error") {
      const settings = await getSoldImageSettings();
      const applyAfter = new Date(Date.now() + settings.delayHours * 60 * 60 * 1000);
      await markPending(productId, applyAfter);
      await logSync({ shopifyProductId: productId, action: "sold_image_scheduled", message: `applyAfter=${applyAfter.toISOString()}` });
    }
  } else if (isBackInStock(product) && existing?.status === "applied") {
    await markRestoring(productId);
    await logSync({ shopifyProductId: productId, action: "sold_image_restore_scheduled" });
  }

  // Best-effort inline processing (delay=0 / restore). Never let this fail
  // the webhook response — the daily cron picks up anything left pending.
  // Errors are already logged inside processProductNow/soldImageService.
  const soldImageResult = await processProductNow(productId).catch(() => "none" as const);

  // The sold-sticker / restore-to-original swap above just changed this
  // product's Shopify photos, but a product that just sold out has
  // hasPositiveInventory(product) === false by definition — which skips the
  // whole GoedGeplaatst block further down, so an already-published ad kept
  // showing its stale, pre-sticker photos forever (confirmed: this is why
  // buyers never saw a "verkocht" sticker on the live Marktplaats ad after
  // stock hit 0). Force a resync of the existing ad's photos here,
  // independent of that inventory gate — but only for a product that
  // already has a real, successfully-published ad: this must never create
  // a brand-new ad for an out-of-stock product.
  if (soldImageResult !== "none") {
    const existingLink = await getLinkForShopifyProduct(productId).catch(() => null);
    const hasSucceededBefore = existingLink?.concept_status === "concept" && Number(existingLink.goedgeplaatst_ad_id) > 0;
    if (hasSucceededBefore) {
      autoCreateGoedgeplaatstConceptAd(productId, { forceImageResync: true }).catch(() => {
        /* autoCreateGoedgeplaatstConceptAd already logs its own failures */
      });
    }
  }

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
    if (!isWoocommerceImport && product.status === "active") {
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
        autoSyncGoedgeplaatstTitle(product).catch(() => {
          /* autoSyncGoedgeplaatstTitle already logs its own failures */
        });
      }
    }

    if (!isWoocommerceImport) {
      // Covers the common create-then-add-photos flow: products-create fired
      // with zero images (so autoPostProductToInstagram skipped), the photos
      // landed in this update. Own idempotency guard (instagram_post table)
      // means this is a cheap no-op on every later update once posted.
      // Deliberately NOT awaited — see the matching comment in
      // app/api/webhooks/products-create/route.ts for why (the function's
      // own grace-period delay must not hold up this webhook response).
      autoPostProductToInstagram(productId, product.created_at).catch(() => {
        /* autoPostProductToInstagram already logs its own failures */
      });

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

  return NextResponse.json({ ok: true });
}
