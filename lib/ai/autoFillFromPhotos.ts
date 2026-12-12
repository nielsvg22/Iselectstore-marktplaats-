// Auto-runs the same AI photo recognition used in the quick-create/
// product-details panels (see app/api/ai/recognize + app/api/ai/apply),
// but server-side on the products-create/products-update webhook, so it
// also covers a product made or edited through Shopify's OWN native
// "Dupliceren"/"Nieuw product" screens — which never touch our extension
// and so never trigger the AI panel manually.
//
// Deliberately conservative: only ever fills a field that is CURRENTLY
// EMPTY. Whatever Twan types himself (in the title or directly into a
// field) always wins — this never overwrites an existing value, matching
// the same rule lib/templates/modelSpecs.ts's auto-fill already follows.
// Writes land in the same `mkt` namespace app/api/ai/apply uses, read by
// getStructuredFields/the storefront (see lib/shopify/metafields.ts).
import { getStructuredFields, setStructuredField, ShopifyProduct } from "../shopify/client";
import { getTemplate } from "../templates/registry";
import { ALLOWED_AI_FIELDS, AI_FIELD_METAFIELD_TYPE } from "./allowedFields";
import { ProductImageRecognitionService } from "./productImageRecognitionService";
import { createVisionProviderFromEnv } from "./visionProviderFactory";
import type { ImageInput } from "./types";
import { logSync } from "../logging";

async function imageUrlToDataUrl(url: string): Promise<ImageInput | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    const buffer = Buffer.from(await res.arrayBuffer());
    return { dataUrl: `data:${contentType};base64,${buffer.toString("base64")}`, filename: url.split("/").pop() };
  } catch {
    return null;
  }
}

/**
 * Looks at which AI-fillable fields are still empty for this product and,
 * if any are, runs photo recognition on its current images to fill them in.
 * Safe to call on every webhook delivery: once a field is filled, it drops
 * out of the "missing" set on the next run, so this naturally stops doing
 * anything once the product is complete (or once photos genuinely don't
 * show a field — that field just stays flagged as missing, same as it would
 * for a product nobody ever ran AI recognition on by hand).
 */
export interface AutoFillOutcome {
  filled: { key: string; value: string | number }[];
  /** Why nothing was filled, when filled is empty — lets a manual "Info ophalen"
   * button in the extension show a real reason instead of silence. */
  reason?: string;
}

export async function autoFillMissingFieldsFromPhotos(productId: string, product: ShopifyProduct): Promise<AutoFillOutcome> {
  const template = getTemplate(product.product_type);
  if (!template) return { filled: [], reason: "Onbekend producttype." };

  const allowedFieldKeys = ALLOWED_AI_FIELDS[template.productType] ?? [];
  if (allowedFieldKeys.length === 0) return { filled: [], reason: "Geen AI-herkenning beschikbaar voor dit producttype." };

  if (!product.images || product.images.length === 0) return { filled: [], reason: "Dit product heeft nog geen foto's." };

  try {
    const existingValues = await getStructuredFields(productId);
    const missingKeys = allowedFieldKeys.filter((key) => !existingValues[key]?.trim());
    if (missingKeys.length === 0) return { filled: [], reason: "Alle velden die AI kan invullen staan al ingevuld." };

    const provider = createVisionProviderFromEnv();
    if (!provider) return { filled: [], reason: "AI-service is niet geconfigureerd." };

    const sortedImages = [...product.images].sort((a, b) => a.position - b.position);
    const imageInputs = (await Promise.all(sortedImages.slice(0, 5).map((img) => imageUrlToDataUrl(img.src)))).filter(
      (img): img is ImageInput => img !== null
    );
    if (imageInputs.length === 0) return { filled: [], reason: "Foto's konden niet worden opgehaald." };

    const service = new ProductImageRecognitionService(provider);
    const result = await service.recognize({
      productType: template.productType,
      images: imageInputs,
      existingValues,
    });

    // Only ever write a field that was missing AND has no existing value to
    // conflict with — recognize() already only reports differsFromExisting
    // for fields that had a value, but missingKeys already guarantees that
    // can't happen here; kept as a second guard in case that ever changes.
    const toWrite = result.fields.filter((f) => missingKeys.includes(f.key) && !f.differsFromExisting);
    if (toWrite.length === 0) return { filled: [], reason: "Geen bruikbare informatie gevonden op de foto's." };

    for (const field of toWrite) {
      const mfType = AI_FIELD_METAFIELD_TYPE[field.key] ?? "single_line_text_field";
      await setStructuredField(productId, field.key, String(field.value), mfType);
    }

    await logSync({
      shopifyProductId: productId,
      action: "ai_auto_fill_from_photos",
      message: `Automatisch aangevuld vanaf foto's: ${toWrite.map((f) => `${f.key}=${f.value}`).join(", ")}`,
    });

    return { filled: toWrite.map((f) => ({ key: f.key, value: f.value })) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logSync({ shopifyProductId: productId, action: "ai_auto_fill_from_photos_error", message }).catch(() => {});
    return { filled: [], reason: "Er ging iets mis bij het ophalen van de informatie." };
  }
}
