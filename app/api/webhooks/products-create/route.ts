import { NextRequest, NextResponse } from "next/server";
import { verifyShopifyWebhookHmac } from "@/lib/soldImage/webhookAuth";
import { getShopifyListingData, hasPositiveInventory, setProductSeo } from "@/lib/shopify/client";
import { buildSeoTitle, buildSeoDescription } from "@/lib/shopify/seo";
import { watermarkProductImages } from "@/lib/watermark/watermarkService";
import { logSync } from "@/lib/logging";
import { syncDescriptionNumbers } from "@/services/shopify/syncDescriptionNumbers";
import { updateLifecycleState } from "@/services/catalog/lifecycleService";
import { checkProductObjectAndNotify } from "@/services/inventory/notificationService";
import { autoCreateGoedgeplaatstConceptAd } from "@/lib/goedgeplaatst/autoSync";
import { autoPostProductToInstagram } from "@/lib/instagram/autoSync";
import { autoPostProductToTiktok } from "@/lib/tiktok/autoSync";
import { autoPostProductToFacebook } from "@/lib/facebook/autoSync";
import { autoSyncCatalogCondition } from "@/lib/catalog/autoSync";
import { checkTemplateCompletenessAndNotify } from "@/lib/catalog/completenessCheck";
import { autoFillMissingFieldsFromPhotos } from "@/lib/ai/autoFillFromPhotos";
import { isLinkedWoocommerceProduct } from "@/lib/woocommerce/productLink";
import { publishToOnlineStore, publishToFacebookInstagram } from "@/services/shopify/publications";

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

  const listingData = await getShopifyListingData(productId);
  const { product, customFields } = listingData;
  await syncDescriptionNumbers(listingData).catch((error: unknown) =>
    logSync({ shopifyProductId: productId, action: "description_metafields_error", message: String(error) }).catch(() => {})
  );


  // Imported via lib/woocommerce/sync.ts (BestBuyPhone.nl one-way sync) —
  // explicitly excluded from GoedGeplaatst/Instagram/TikTok/Facebook
  // auto-publish (see that module's own header comment); every other
  // automation below (SEO, lifecycle, condition, watermarking, restock
  // notifications) still runs the same as for any other product.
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

  // Covers Shopify's own native "Dupliceren" screen (Twan/Niels' actual
  // workflow for most new listings, per the comment above): Shopify does
  // NOT carry a product's sales-channel publications over to the
  // duplicate, so every duplicated product silently started out invisible
  // on iselectstore.nl (the Online Store publication) until someone
  // noticed and ticked the channel on by hand in Shopify Admin. Runs for
  // every product this webhook sees, not just ones made through our own
  // quick-create tool (lib/services/shopify/quickProductService.ts has its
  // own copy of this same call for that path, since Shopify only fires
  // this webhook once creation is fully committed). Excluded for
  // WooCommerce imports, same as the social/marketplace auto-publish steps
  // below — that catalog belongs to the separate BestBuyPhone.nl webshop,
  // not iselectstore.nl's Online Store channel. Best-effort: a publish
  // failure never blocks the rest of this webhook, and is only logged.
  if (!isWoocommerceImport) {
    await publishToOnlineStore(productId).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      logSync({ shopifyProductId: productId, action: "online_store_publish_error", message }).catch(() => {});
    });

    // Same gap, same fix, for the "Facebook & Instagram" channel — Twan
    // noticed that toggle off too after duplicating a product. Independent
    // try/catch: a failure here (e.g. the Meta catalog rejecting this
    // product) must never affect the Online Store publish above or vice versa.
    await publishToFacebookInstagram(productId).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      logSync({ shopifyProductId: productId, action: "facebook_instagram_publish_error", message }).catch(() => {});
    });
  }

  // Always (re)generate from this product's own data at creation, never only
  // when blank: Shopify's native "Dupliceren" copies the SOURCE product's SEO
  // title/description onto the new one, so a non-blank value here is never a
  // merchant's own custom text (nobody can type SEO copy within the same
  // instant this webhook fires) — it's stale, wrong-product copy-paste that
  // must be overwritten, not preserved. Quick Create never sets these fields
  // itself, so a from-scratch product still starts blank and is unaffected.
  {
    const price = product.variants?.[0]?.price;
    if (price) {
      await setProductSeo(productId, buildSeoTitle(product.title), buildSeoDescription(product.title, customFields, price))
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          logSync({ shopifyProductId: productId, action: "seo_generate_error", message }).catch(() => {});
        });
    }
  }

  // Covers exactly the same "created via Shopify's own native screen" case
  // as checkTemplateCompletenessAndNotify just below, but tries to actually
  // FIX it first: runs the same AI photo recognition the quick-create/
  // product-details panels offer manually, filling in only fields that are
  // still empty (title/manually-typed values always win — see that
  // module's header comment). Chained (not awaited — same reasoning as the
  // GoedGeplaatst/social calls below: an image download + vision-API round
  // trip is too slow to hold up this webhook response without risking a
  // Shopify retry) so the completeness check still only runs after this has
  // had its chance to close the gap. Never relevant for a WooCommerce
  // import, same reasoning as checkTemplateCompletenessAndNotify below.
  if (!isWoocommerceImport) {
    autoFillMissingFieldsFromPhotos(productId, product)
      .catch(() => {
        /* autoFillMissingFieldsFromPhotos already logs its own failures */
      })
      .then(() => {
        checkTemplateCompletenessAndNotify(productId, product).catch(() => {
          /* checkTemplateCompletenessAndNotify already logs its own failures */
        });
      });
  }

  await updateLifecycleState(product).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    logSync({ shopifyProductId: productId, action: "lifecycle_update_error", message }).catch(() => {});
  });

  // Sets the product condition attribute for Google Shopping + Meta
  // (new/used, never "refurbished" — this store never refurbishes
  // anything, it resells inspected used devices), derived from product
  // type. Runs regardless of stock level — a listing shouldn't wait for
  // inventory to get this set. See lib/catalog/condition.ts.
  await autoSyncCatalogCondition(
    productId,
    product.product_type,
    product.variants.map((v) => v.id)
  ).catch(() => {
    /* autoSyncCatalogCondition already logs its own failures */
  });

  // Covers the (uncommon) case a product is created with photos already
  // attached. The usual create-then-add-photos flow is handled by the same
  // call in products-update. Idempotent, never fails the webhook.
  const watermarkResult = await watermarkProductImages(productId, product).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    logSync({ shopifyProductId: productId, action: "watermark_error", message }).catch(() => {});
    return null;
  });

  if (hasPositiveInventory(product)) {
    await checkProductObjectAndNotify(product).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      logSync({ shopifyProductId: productId, action: "inventory_notification_error", message }).catch(() => {});
    });

    // Second, independent placement route (lib/goedgeplaatst/) — saves a
    // GoedGeplaatst concept ad automatically the moment a new, in-stock
    // product is added, instead of requiring a manual click in the admin
    // panel. Status stays "concept" unless GOEDGEPLAATST_ALLOW_PUBLISH is
    // explicitly true (hard-guarded in lib/goedgeplaatst/config.ts), same
    // safety boundary as the manual button. Gated on inventory for the same
    // reason the inventory notification above is: no point creating a
    // concept for a product that isn't sellable yet.
    //
    // Deliberately NOT awaited (same reasoning as the Instagram/TikTok/
    // Facebook calls below): this does its own Shopify + GoedGeplaatst API
    // round-trips (now two, since the auto-publish step added one more),
    // serialized per product by its own in-process lock. Awaiting it here
    // held up this webhook's HTTP response long enough to blow past
    // Shopify's webhook timeout during a burst of rapid edits, which made
    // Shopify retry the delivery — stacking MORE of this same work on top
    // and tipping the account over its 2-req/s Admin API rate limit
    // (confirmed live: 429 "Exceeded 2 calls per second").
    // Also gated on GOEDGEPLAATST_AUTO_SYNC_ENABLED (default true) — same
    // flag and reasoning as in products-update/route.ts.
    if (product.status === "active" && !isWoocommerceImport && process.env.GOEDGEPLAATST_AUTO_SYNC_ENABLED !== "false") {
      const imagesUnchanged = watermarkResult?.processed === 0 && watermarkResult.errors === 0;
      autoCreateGoedgeplaatstConceptAd(productId, { listingData: imagesUnchanged ? listingData : undefined }).catch(() => {
        /* autoCreateGoedgeplaatstConceptAd already logs its own failures */
      });
    }

    // Third/fourth/fifth channels — Instagram, TikTok, Facebook auto-posting.
    // Gated on SOCIAL_AUTO_POST_ENABLED (default true) so these can be
    // switched off temporarily — e.g. while isolating a GoedGeplaatst-only
    // test — without touching the GoedGeplaatst/inventory/lifecycle logic
    // above, which always keeps running regardless of this flag.
    if (process.env.SOCIAL_AUTO_POST_ENABLED !== "false") {
      // Auto-posts the product to Instagram. UNLIKE TikTok/Facebook/
      // GoedGeplaatst below, deliberately NOT gated on isWoocommerceImport
      // (explicit 2026-12-14 decision) — a product still managed by the old
      // BestBuyPhone.nl webshop gets promoted on Instagram the same as any
      // other product; only the marketplace listings stay excluded. Currently
      // points at a separate TEST Instagram account (see lib/instagram/
      // config.ts's INSTAGRAM_ENVIRONMENT) until that's deliberately switched
      // to the real iSelectStore account; a missing token forces mock mode
      // either way, so this is a safe no-op until credentials are configured.
      // Deliberately NOT awaited — the function itself waits out a grace
      // period (INSTAGRAM_POST_DELAY_SECONDS) before actually posting, to
      // let a merchant's in-progress multi-photo upload finish landing, and
      // that wait must not hold up this webhook response.
      autoPostProductToInstagram(productId, product.created_at).catch(() => {
        /* autoPostProductToInstagram already logs its own failures */
      });

      if (!isWoocommerceImport) {
        // Auto-posts the product to TikTok as a photo carousel. Currently
        // points at a separate TEST TikTok Sandbox app (see
        // lib/tiktok/config.ts's TIKTOK_ENVIRONMENT) until that's
        // deliberately switched to the real iSelectStore account; a missing
        // token forces mock mode either way, so this is a safe no-op until
        // credentials are configured. Also deliberately not awaited — same
        // grace-period reasoning as autoPostProductToInstagram above.
        autoPostProductToTiktok(productId).catch(() => {
          /* autoPostProductToTiktok already logs its own failures */
        });

        // Auto-posts the product to the iSelectStore Facebook Page. Currently
        // mock-only until FACEBOOK_TEST_PAGE_ID/FACEBOOK_TEST_PAGE_ACCESS_TOKEN
        // (or the production pair) are configured — see lib/facebook/config.ts.
        // Also deliberately not awaited, same grace-period reasoning as the
        // other channels above.
        autoPostProductToFacebook(productId).catch(() => {
          /* autoPostProductToFacebook already logs its own failures */
        });
      }
    }
  }

  return NextResponse.json({ ok: true });
}
