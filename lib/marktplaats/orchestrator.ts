import { resolveListingCondition } from "./conditionMap";
import { resolveGoedgeplaatstCategoryId } from "../goedgeplaatst/categoryMap";
import { getShopifyListingData, ShopifyListingData } from "../shopify/client";
import { getTemplate, listProductTypes } from "../templates/registry";
import { ProductTemplate } from "../templates/types";
import { getCategoryMapping } from "./categoryService";
import { getAttributesForProductType } from "./attributeCache";
import { mapProductToAttributes, AttributeMappingResult } from "./mappingEngine";
import { generateShopifyTitle, generateMarktplaatsTitle } from "./titleGenerator";
import { generateMarktplaatsDescription, readDescriptionNumbers, shopifyBodyHtmlToText } from "./descriptionGenerator";
import { runPreflightValidation, ValidationResult } from "./validator";
import { buildMarktplaatsPayload } from "./payloadBuilder";
import { query } from "../db";
import { getStorefrontBase } from "../../services/inventory/notificationService";

export interface ProductPreview {
  shopifyProductId: string;
  shopifyCreatedAt: string | null;
  shopifyStatus: string | null;
  productType: string;
  goedgeplaatstCondition?: string | null;
  shopifyTitle: string;
  marktplaatsTitle: string;
  goedgeplaatstTitle: string;
  marktplaatsDescription: string;
  categoryMapping: Awaited<ReturnType<typeof getCategoryMapping>>;
  mappingSource: "mock" | "cache" | "live";
  attributeResults: AttributeMappingResult[];
  validation: ValidationResult;
  payloadPreview: ReturnType<typeof buildMarktplaatsPayload>;
  imageUrls: string[];
  /**
   * Shopify's variant `barcode` field, real EAN/UPC data when the merchant
   * set one — never invented. null when Shopify has no barcode for the
   * first variant. Consumed by lib/goedgeplaatst/mapper.ts to auto-fill the
   * GoedGeplaatst "ean" attribute; a manual override in the portal is only
   * used as a fallback when this is null (see GoedgeplaatstSection).
   */
  ean: string | null;
  /**
   * Resolved template + structured Shopify metafield data (mkt.*) incl.
   * template defaults — the single input the mapping was computed from.
   * Exposed so downstream publishers (the future official API publisher
   * lib/marktplaats/apiPublisher.ts and the local Playwright browser test
   * lib/marktplaats/browserTest/) can reuse the exact same values without
   * re-reading or re-deriving them (rule: one mapping, reused everywhere).
   */
  template: ProductTemplate;
  data: Record<string, string>;
  price: number;
  /** Shopify's public Online Store URL, or null until Shopify publishes the product there. */
  productUrl: string | null;
}

async function getStoredOverrides(shopifyProductId: string): Promise<{ customTitle?: string; customDescription?: string }> {
  const rows = await query<{ custom_title: string | null; custom_description: string | null }>(
    "SELECT custom_title, custom_description FROM marktplaats_product WHERE shopify_product_id = $1",
    [shopifyProductId]
  );
  const row = rows[0];
  return { customTitle: row?.custom_title ?? undefined, customDescription: row?.custom_description ?? undefined };
}

/**
 * Runs the full, side-effect-free pipeline used by both "Test Marktplaats
 * mapping" and the preview step before a real publish (FASE 26 / #18).
 */
export async function buildProductPreview(shopifyProductId: string, listingData?: ShopifyListingData): Promise<ProductPreview> {
  const { product, structuredFields: rawData } = listingData ?? await getShopifyListingData(shopifyProductId);
  const overrides = await getStoredOverrides(shopifyProductId);

  const template = getTemplate(product.product_type);
  if (!template) {
    throw new Error(`Geen producttemplate gevonden voor Shopify product type "${product.product_type}". Ondersteund: ${listProductTypes().join(", ")}.`);
  }

  // Fill in constant/sensible defaults (e.g. manufacturer info, "zonder
  // abonnement") for fields the merchant left empty in Shopify.
  const data: Record<string, string> = { ...rawData, ...readDescriptionNumbers(product.body_html) };
  for (const field of template.fields) {
    if ((!data[field.key] || data[field.key].trim().length === 0) && field.default) {
      data[field.key] = field.default;
    }
  }

  // sell_price is a *custom* metafield that only Quick Create ever writes —
  // a product created via Shopify's own "Nieuw product"-formulier (or any
  // other route that bypasses Quick Create) never gets it set, so it stayed
  // permanently blank here. The template marks it required, which made
  // runPreflightValidation reject every such product forever (confirmed
  // live: 77 failed auto_create_concept_ad attempts over 25 minutes for one
  // natively-created product, none of them logged anywhere obvious since
  // it's a silent "not publishable" skip, not an error). Shopify's own
  // variant price is the authoritative sale price regardless of how the
  // product was created, so that's the correct fallback here.
  if (!data.sell_price || data.sell_price.trim().length === 0) {
    const variantPrice = product.variants[0]?.price;
    if (variantPrice) {
      data.sell_price = variantPrice;
    }
  }

  // Falls back to Shopify's own catalog title when the structured mkt.*
  // fields this is normally built from were never filled in (e.g. a product
  // migrated in bulk, never touched in this app's own editor) — otherwise
  // this, and the marktplaatsTitle derived from it, come out empty even
  // though the product plainly has a real title, which GoedGeplaatst then
  // rejects outright ("title-too-short").
  const shopifyTitle = generateShopifyTitle(template, data) || product.title;
  const marktplaatsTitle = generateMarktplaatsTitle(template, data, shopifyTitle, overrides.customTitle);
  // Shopify can copy structured fields when duplicating a product. Use the
  // saved title for GoedGeplaatst so those fields cannot restore the old title.
  const goedgeplaatstTitle = product.title.trim() || marktplaatsTitle;
  const marktplaatsDescription = generateMarktplaatsDescription(template, data, goedgeplaatstTitle, product.body_html, overrides.customDescription);

  const { mapping, attributes, source } = await getAttributesForProductType(product.product_type);
  const attributeResults = await mapProductToAttributes(template, data, mapping.l2CategoryId, attributes);

  // A derived photo (sold-sticker "verkocht-{id}.jpg" or watermark "wm-{id}.jpg")
  // embeds its source image's own Shopify id in its filename — the same
  // convention snippets/product-card.liquid already relies on. A retry that
  // uploaded the derived photo but failed to remove the original leaves
  // both sitting in product.images at once, which otherwise sends the same
  // photo twice (once plain, once processed) to every ad channel. Drop the
  // stale original whenever its processed replacement is also present.
  const sortedImages = product.images.sort((a, b) => a.position - b.position);
  const supersededSourceIds = new Set(
    sortedImages
      .map((img) => img.src.split("?")[0].split("/").pop() ?? "")
      .map((filename) => filename.match(/^(?:verkocht|wm)-(\d+)/i)?.[1])
      .filter((id): id is string => Boolean(id))
  );
  const imageUrls = sortedImages
    .filter((img) => !supersededSourceIds.has(String(img.id)))
    .map((img) => img.src);
  const price = Number(product.variants[0]?.price ?? 0);
  const rawBarcode = product.variants[0]?.barcode ?? null;
  const ean = rawBarcode && rawBarcode.trim().length > 0 ? rawBarcode.trim() : null;

  // `product.online_store_url` is a known-unreliable Shopify REST field —
  // it comes back null for most fetches regardless of whether the product
  // is actually published (confirmed: this silently sent no "url" to
  // GoedGeplaatst, which then fell back to the account's generic website
  // link on the live ad instead of linking to this specific product).
  // Build it ourselves from the storefront domain + handle instead, same
  // as lib/marktplaats/feedBuilder.ts already does.
  const storefrontBase = getStorefrontBase();
  const productUrl = product.handle && storefrontBase ? `${storefrontBase}/products/${product.handle}` : null;

  const usesGoedgeplaatst = resolveGoedgeplaatstCategoryId(product.product_type) !== null;
  const goedgeplaatstCondition = usesGoedgeplaatst
    ? resolveListingCondition(product.title, shopifyBodyHtmlToText(product.body_html ?? "").replace(/<\/?b>/gi, ""), data.condition ?? "")
    : undefined;
  const validation = runPreflightValidation({
    template,
    data,
    categoryMapping: mapping,
    attributeResults,
    title: marktplaatsTitle,
    description: marktplaatsDescription,
    imageCount: imageUrls.length,
    conditionHandledByPortal: usesGoedgeplaatst,
  });

  const payloadPreview = buildMarktplaatsPayload({
    categoryMapping: mapping,
    title: marktplaatsTitle,
    description: marktplaatsDescription,
    price,
    attributeResults,
    imageUrls,
  });

  return {
    shopifyProductId,
    shopifyCreatedAt: product.created_at ?? null,
    shopifyStatus: product.status ?? null,
    productType: product.product_type,
    goedgeplaatstCondition,
    shopifyTitle,
    marktplaatsTitle,
    goedgeplaatstTitle,
    marktplaatsDescription,
    categoryMapping: mapping,
    mappingSource: source,
    attributeResults,
    validation,
    payloadPreview,
    imageUrls,
    ean,
    template,
    data,
    price,
    productUrl,
  };
}
