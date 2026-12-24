// Quick-create / quick-edit product service behind the Admin UI extension.
// Reuses the existing Shopify REST client, template registry and title
// generators so a product created here is indistinguishable from one created
// through the regular admin flow: same vendor/tags, tracked inventory of 1,
// structured `mkt` metafields + storefront `custom` mirror, which keeps the
// Marktplaats publish flow, voorraadmeldingen, admin panel and AI flow working
// without any changes.
import {
  getProduct,
  createProduct,
  updateProduct,
  setProductMetafields,
  getStructuredFields,
  getListingModel,
  addProductImage,
  ShopifyProduct,
} from "@/lib/shopify/client";
import { getTemplate, listProductTypes } from "@/lib/templates/registry";
import {
  validateQuickProductData,
  applyTemplateDefaults,
  QuickProductIssue,
} from "@/lib/templates/quickProduct";
import { metafieldsForTemplateData } from "@/lib/shopify/metafields";
import {
  generateShopifyTitle,
  generateMarktplaatsTitle,
} from "@/lib/marktplaats/titleGenerator";
import { logSync } from "@/lib/logging";
import { query } from "@/lib/db";
import { publishToOnlineStore, publishToFacebookInstagram } from "@/services/shopify/publications";

export type ProductStatus = "draft" | "active";

export class QuickProductError extends Error {
  constructor(
    message: string,
    public status: number = 400,
    public issues?: QuickProductIssue[]
  ) {
    super(message);
    this.name = "QuickProductError";
  }
}

export interface QuickProductResult {
  productId: string;
  title: string;
  handle?: string;
  status?: string;
  productType: string;
  shopifyTitle: string;
  marktplaatsTitle: string;
  imagesAdded?: number;
  /** Best-effort warnings that never undo the already-created product (e.g. the Online Store channel could not be auto-selected). */
  warnings?: string[];
}

export interface QuickProductRead {
  productId: string;
  productType: string;
  knownProductTypes: string[];
  title: string;
  status?: string;
  shopifyTitle: string;
  marktplaatsTitle: string;
  values: Record<string, string>;
}

function assertProductId(productId: string): string {
  const raw = String(productId || "").trim();
  const gid = /^gid:\/\/shopify\/Product\/(\d+)$/.exec(raw);
  const id = gid ? gid[1] : raw;
  if (!/^\d+$/.test(id)) {
    throw new QuickProductError("Ongeldig product-id.", 400);
  }
  return id;
}

function validateOrThrow(
  productType: string,
  values: Record<string, unknown>
): Record<string, string> {
  const result = validateQuickProductData(productType, values);
  if (!result.ok) {
    throw new QuickProductError(
      "Vul de gemarkeerde velden correct in.",
      400,
      result.issues
    );
  }
  return result.values;
}

function buildTitles(
  productType: string,
  values: Record<string, string>
): { shopifyTitle: string; marktplaatsTitle: string } {
  const template = getTemplate(productType);
  if (!template) {
    throw new QuickProductError("Onbekend producttype.", 400);
  }
  const shopifyTitle = generateShopifyTitle(template, values);
  if (shopifyTitle.trim().length === 0) {
    throw new QuickProductError(
      "De Shopify-titel komt leeg uit de titelvelden — vul minstens de titelvelden in.",
      400,
      [{ key: "model", message: "De titelvelden moeten minstens één waarde hebben." }]
    );
  }
  const marktplaatsTitle = generateMarktplaatsTitle(template, values, shopifyTitle);
  return { shopifyTitle, marktplaatsTitle };
}

async function getProductOr404(productId: string): Promise<ShopifyProduct> {
  try {
    return await getProduct(productId);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("404")) {
      throw new QuickProductError("Product niet gevonden.", 404);
    }
    // shopifyFetchRaw's eigen retry/backoff (lib/shopify/client.ts) geeft
    // het soms toch op als er op dat moment veel tegelijk naar de Shopify
    // API gaat (bv. een stuwmeer aan webhook-herleveringen) — dat verdient
    // een duidelijke "probeer het zo opnieuw"-melding i.p.v. de generieke
    // "kon niet worden geladen", die klinkt als een permanente fout.
    if (message.includes("429")) {
      throw new QuickProductError("Shopify is op dit moment druk bezig (snelheidslimiet) — probeer het over een paar seconden opnieuw.", 503);
    }
    throw new QuickProductError("Het product kon niet worden geladen.", 502);
  }
}

async function storedMarktplaatsOverride(
  productId: string
): Promise<{ customTitle?: string }> {
  try {
    const rows = await query<{ custom_title: string | null }>(
      "SELECT custom_title FROM marktplaats_product WHERE shopify_product_id = $1",
      [productId]
    );
    return { customTitle: rows[0]?.custom_title ?? undefined };
  } catch {
    return {};
  }
}

export interface CreateQuickProductInput {
  productType: string;
  values: Record<string, unknown>;
  status: ProductStatus;
  /** Optional photos to attach right after creation — filename + raw base64 (no "data:...;base64," prefix). Best-effort: a failed image never rolls back the already-created product. */
  images?: { filename: string; data: string }[];
}

export async function createQuickProduct(
  input: CreateQuickProductInput
): Promise<QuickProductResult> {
  if (input.status !== "draft" && input.status !== "active") {
    throw new QuickProductError("Status moet 'draft' of 'active' zijn.", 400);
  }
  const template = getTemplate(input.productType);
  if (!template) {
    throw new QuickProductError("Onbekend producttype.", 400, [
      { key: "productType", message: "Kies een geldig producttype." },
    ]);
  }

  const values = validateOrThrow(input.productType, input.values);
  const { shopifyTitle, marktplaatsTitle } = buildTitles(input.productType, values);

  const product = await createProduct({
    title: shopifyTitle,
    product_type: input.productType,
    vendor: "iSelectStore",
    tags: `${input.productType}, pre-owned`,
    status: input.status,
    variants: [
      {
        price: values.sell_price,
        compare_at_price: values.new_price || null,
        inventory_management: "shopify",
        inventory_quantity: 1,
        inventory_policy: "deny",
        requires_shipping: true,
        taxable: true,
        fulfillment_service: "manual",
      },
    ],
  });

  const productId = String(product.id);
  const writes = metafieldsForTemplateData(template, values);
  await setProductMetafields(productId, writes);

  // REST product creation never selects a sales channel — without this, a
  // new product stays invisible on iselectstore.nl (the Online Store
  // publication) until someone manually enables it per product in Shopify,
  // same gap `duplicateProductAsDraft` already works around. Best-effort:
  // never undo the already-created product over a publish failure.
  const warnings: string[] = [];
  try {
    await publishToOnlineStore(productId);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    warnings.push("Webshop kon niet automatisch worden geselecteerd. Vink het kanaal 'Online Store' handmatig aan in Shopify.");
    await logSync({ shopifyProductId: productId, action: "quick_create_publish_error", message }).catch(() => {});
  }
  try {
    await publishToFacebookInstagram(productId);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    warnings.push("Kanaal 'Facebook & Instagram' kon niet automatisch worden geselecteerd. Vink dit handmatig aan in Shopify.");
    await logSync({ shopifyProductId: productId, action: "quick_create_fb_ig_publish_error", message }).catch(() => {});
  }

  let imagesAdded = 0;
  for (const image of input.images ?? []) {
    try {
      await uploadOneImage(productId, image.filename, image.data);
      imagesAdded += 1;
    } catch (err) {
      // The product itself already exists — one bad photo must never undo
      // that, same posture as GoedGeplaatst's image-add step elsewhere.
      const message = err instanceof Error ? err.message : String(err);
      await logSync({ shopifyProductId: productId, action: "quick_create_image_error", message }).catch(() => {});
    }
  }

  await logSync({
    shopifyProductId: productId,
    action: "quick_create",
    message: `type=${input.productType} status=${input.status} metafields=${writes.length} images=${imagesAdded}/${input.images?.length ?? 0} title=${shopifyTitle}`,
  });

  return {
    productId,
    title: product.title,
    handle: product.handle,
    status: input.status,
    productType: input.productType,
    shopifyTitle,
    marktplaatsTitle,
    imagesAdded,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

export interface UpdateQuickProductInput {
  productId: string;
  productType: string;
  values: Record<string, unknown>;
}

export async function updateQuickProduct(
  input: UpdateQuickProductInput
): Promise<QuickProductResult> {
  const productId = assertProductId(input.productId);
  const existing = await getProductOr404(productId);
  const template = getTemplate(input.productType);
  if (!template) {
    throw new QuickProductError("Onbekend producttype.", 400, [
      { key: "productType", message: "Kies een geldig producttype." },
    ]);
  }

  const values = validateOrThrow(input.productType, input.values);
  const { shopifyTitle, marktplaatsTitle } = buildTitles(input.productType, values);

  const typeChanged = existing.product_type !== input.productType;
  const variant = existing.variants[0];
  const productUpdate: Record<string, unknown> = {
    title: shopifyTitle,
    product_type: input.productType,
  };
  if (typeChanged) {
    // Keep the tag convention in sync when the merchant switches template.
    productUpdate.tags = `${input.productType}, pre-owned`;
  }
  if (variant) {
    productUpdate.variants = [
      {
        id: variant.id,
        price: values.sell_price,
        compare_at_price: values.new_price || null,
      },
    ];
  }

  const updated = await updateProduct(productId, productUpdate);
  const writes = metafieldsForTemplateData(template, values);
  await setProductMetafields(productId, writes);

  await logSync({
    shopifyProductId: productId,
    action: "quick_update",
    message: `type=${input.productType} metafields=${writes.length} title=${shopifyTitle}`,
  });

  return {
    productId,
    title: updated.title,
    handle: updated.handle,
    status: updated.status,
    productType: input.productType,
    shopifyTitle,
    marktplaatsTitle,
  };
}

function formatModelForBlock(productType: string, value: string): string {
  const options = getTemplate(productType)?.fields.find(({ key }) => key === "model")?.options;
  const normalized = value.trim().replace(/\s+/g, " ").toLowerCase();
  const fullName = `${productType.toLowerCase()} ${normalized}`;
  return options?.find((option) => option.toLowerCase() === normalized)
    ?? options?.find((option) => option.toLowerCase() === fullName)
    ?? value;
}

export async function readQuickProductModel(productId: string): Promise<{ model: string }> {
  const { productType, model } = await getListingModel(assertProductId(productId));
  return { model: formatModelForBlock(productType, model) };
}

export async function readQuickProduct(productId: string): Promise<QuickProductRead> {
  const id = assertProductId(productId);
  const product: ShopifyProduct = await getProductOr404(id);
  const raw = await getStructuredFields(id);
  const override = await storedMarktplaatsOverride(id);

  const productType = product.product_type;
  const template = getTemplate(productType);

  const values: Record<string, string> = {};
  if (template) {
    for (const field of template.fields) {
      const value = raw[field.key];
      if (value !== undefined && String(value).trim() !== "") {
        values[field.key] = field.key === "model" ? formatModelForBlock(productType, String(value)) : String(value);
      } else if (field.default !== undefined) {
        values[field.key] = field.default;
      }
    }
    // The variant is the authoritative price: show what Shopify has right now
    // (and write it back to the metafield on save, fixing any drift).
    const variant = product.variants[0];
    if (variant) {
      values.sell_price = variant.price;
      if (variant.compare_at_price) values.new_price = variant.compare_at_price;
      else delete values.new_price;
    }
  }

  const shopifyTitle = template
    ? generateShopifyTitle(template, applyTemplateDefaults(template, values))
    : product.title;
  const marktplaatsTitle = template
    ? generateMarktplaatsTitle(
        template,
        applyTemplateDefaults(template, values),
        shopifyTitle,
        override.customTitle
      )
    : product.title;

  return {
    productId: id,
    productType,
    knownProductTypes: listProductTypes(),
    title: product.title,
    status: product.status,
    shopifyTitle,
    marktplaatsTitle,
    values,
  };
}


const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Shared by addQuickProductImage (extension, post-creation) and createQuickProduct's own image upload (admin quick-create, at creation time) — same validation either way. */
async function uploadOneImage(id: string, filename: string, dataBase64: string): Promise<{ imageId: number; src?: string }> {
  const safeName = String(filename || "").split(/[\\/]/).pop() || "product-image.jpg";
  if (!/\.(jpe?g|png|webp|gif)$/i.test(safeName)) {
    throw new QuickProductError(
      "Alleen JPG, PNG, WebP of GIF-afbeeldingen worden ondersteund.",
      400
    );
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(String(dataBase64 || ""), "base64");
  } catch {
    throw new QuickProductError("Ongeldige afbeeldingsdata.", 400);
  }
  if (buffer.length === 0) {
    throw new QuickProductError("Ongeldige afbeeldingsdata.", 400);
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new QuickProductError(
      "Afbeelding is te groot — maximaal 3 MB per afbeelding.",
      400
    );
  }
  const mime = buffer.subarray(0, 4).toString("hex");
  const isImage =
    (mime.startsWith("ffd8ff") && /\.jpe?g$/i.test(safeName)) ||
    (mime === "89504e47" && /\.png$/i.test(safeName)) ||
    (mime.startsWith("474946") && /\.gif$/i.test(safeName)) ||
    (/^52494646/.test(mime) && /\.webp$/i.test(safeName));
  if (!isImage) {
    throw new QuickProductError(
      "Het bestand lijkt geen geldige afbeelding te zijn.",
      400
    );
  }

  const image = await addProductImage(id, buffer, safeName);
  await logSync({
    shopifyProductId: id,
    action: "quick_image",
    message: `file=${safeName} bytes=${buffer.length}`,
  });
  return { imageId: image.id, src: image.src };
}

export async function addQuickProductImage(
  productId: string,
  filename: string,
  dataBase64: string
): Promise<{ imageId: number; src?: string }> {
  const id = assertProductId(productId);
  return uploadOneImage(id, filename, dataBase64);
}
