import { ShopifyProduct, getStructuredFields } from "../shopify/client";
import { getTemplate } from "../templates/registry";
import { validateQuickProductData } from "../templates/quickProduct";
import { createEmailProvider } from "../../services/notifications/emailProviderFactory";
import { logSync } from "../logging";

/**
 * Catches exactly the class of bug seen live twice (MacBook M5, MacBook
 * Neo): a product enters with a recognized iSelect product_type but missing
 * required fields or an invalid dropdown value — most often because it was
 * created via Shopify's OWN native "Dupliceren" action on the products
 * index, which copies metafields as-is and has no hook into this app's own
 * Quick Create validation. The new "Neem over van bestaand product" button
 * (services/shopify/quickProductService.ts's readQuickProduct, called from
 * the extension) re-runs that validation going forward, but nothing stops a
 * merchant from using Shopify's native button instead — so this is the
 * safety net for when that happens anyway: same validation, run from the
 * products/create webhook, surfaced as an email instead of a silently
 * failing GoedGeplaatst/Instagram/TikTok/Facebook auto-post days later.
 *
 * Deliberately read-only and best-effort: never blocks or fails the
 * webhook, never writes anything to the product itself.
 */
export async function checkTemplateCompletenessAndNotify(productId: string, product: ShopifyProduct): Promise<void> {
  const template = getTemplate(product.product_type);
  if (!template) return; // not one of our recognized types — nothing to check

  const raw = await getStructuredFields(productId);
  // sell_price/new_price are never metafields — same as readQuickProduct in
  // quickProductService.ts, the variant's own price is the source of truth.
  // Without this, every single product would falsely report a "missing"
  // sell_price, since getStructuredFields only ever returns metafields.
  const variant = product.variants[0];
  if (variant) {
    raw.sell_price = variant.price;
    if (variant.compare_at_price) raw.new_price = variant.compare_at_price;
  }
  const result = validateQuickProductData(product.product_type, raw);
  if (result.ok) return;

  await logSync({
    shopifyProductId: productId,
    action: "template_completeness_error",
    message: `type=${product.product_type}: ${result.issues.map((i) => i.message).join(" ")}`,
  }).catch(() => {});

  try {
    const to = process.env.SHOP_NOTIFY_EMAIL || "info@iselectstore.nl";
    const provider = createEmailProvider();
    const adminUrl = `https://${process.env.SHOPIFY_STORE_DOMAIN || ""}/admin/products/${productId}`;
    const issueLines = result.issues.map((i) => `- ${i.message}`).join("\n");
    const issueListHtml = result.issues.map((i) => `<li>${i.message}</li>`).join("");

    await provider.send({
      to,
      subject: `Controleer product: "${product.title}" mist gegevens`,
      text: [
        `"${product.title}" (${product.product_type}) heeft onvolledige of ongeldige gegevens:`,
        "",
        issueLines,
        "",
        "Dit gebeurt meestal als een product via Shopify's eigen 'Dupliceren'-knop is gemaakt — gebruik liever 'Neem over van bestaand product' in Nieuw product via iSelect template.",
        "",
        adminUrl,
      ].join("\n"),
      html: [
        `<p><strong>"${product.title}"</strong> (${product.product_type}) heeft onvolledige of ongeldige gegevens:</p>`,
        `<ul>${issueListHtml}</ul>`,
        `<p>Dit gebeurt meestal als een product via Shopify's eigen "Dupliceren"-knop is gemaakt — gebruik liever "Neem over van bestaand product" in <em>Nieuw product via iSelect template</em>.</p>`,
        `<p><a href="${adminUrl}">Open product in Shopify</a></p>`,
      ].join("\n"),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logSync({ shopifyProductId: productId, action: "template_completeness_notify_error", message }).catch(() => {});
  }
}
