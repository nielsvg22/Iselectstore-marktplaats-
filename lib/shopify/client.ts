// Thin Shopify Admin REST client. Shopify is the source of truth: this
// module only reads/writes the same store the storefront theme uses, via
// an app-reserved metafield namespace for structured product data. Using
// $app: means these fields are private to this app and never show up in
// Shopify's generic native metafields UI — only our own Admin UI
// extension surfaces them, filtered per product type.

import { getOnlineStorePublicationId } from "@/services/shopify/publications";
import { WOOCOMMERCE_SOURCE_NAMESPACE, WOOCOMMERCE_SOURCE_KEY, WOOCOMMERCE_SOURCE_VALUE } from "@/lib/woocommerce/config";
import { MKT_NAMESPACE, MetafieldWrite } from "./metafields";
import { getShopifyAccessToken } from "./tokenService";

export { MKT_NAMESPACE };

export interface ShopifyImage {
  id: number;
  src: string;
  position: number;
}

export interface ShopifyMetafield {
  id?: number;
  namespace: string;
  key: string;
  // Shopify returns this as a native JSON number/boolean for metafields
  // whose *definition* type is numeric/boolean (e.g. number_integer),
  // even though older/untyped metafields come back as plain strings.
  value: string | number | boolean;
  type: string;
}

export interface ShopifyVariant {
  id: number;
  price: string;
  compare_at_price: string | null;
  inventory_quantity: number;
  /** null/"" means Shopify isn't tracking inventory for this variant — a 0 quantity there means nothing. */
  inventory_management: string | null;
  /**
   * Shopify's own EAN/UPC field. Was already present in Shopify's raw REST
   * response but silently dropped by this interface — added so real,
   * already-available Shopify data can flow through to GoedGeplaatst's "ean"
   * attribute (lib/marktplaats/orchestrator.ts / lib/goedgeplaatst/mapper.ts)
   * instead of that field staying empty for no reason. null/"" means Shopify
   * has no barcode set for this variant.
   */
  barcode: string | null;
  /** Needed for setInventoryQuantity() — REST's product-update endpoint has no "just set the stock" field, only this location-scoped inventory_levels/set.json call does. Already present in Shopify's raw REST response, just not previously typed here. Optional: existing test fixtures construct partial variant objects without it. */
  inventory_item_id?: number;
}

export interface ShopifyProduct {
  id: number;
  title: string;
  created_at?: string;
  updated_at?: string;
  product_type: string;
  vendor: string;
  body_html: string | null;
  handle?: string;
  online_store_url?: string | null;
  status?: string;
  tags?: string;
  images: ShopifyImage[];
  variants: ShopifyVariant[];
  /** "Page title" in Admin → product → SEO. Blank/null means Shopify falls back to the product title. */
  metafields_global_title_tag?: string | null;
  /** "Meta description" in Admin → product → SEO. Blank/null means Shopify falls back to a truncated body_html. */
  metafields_global_description_tag?: string | null;
}

async function config() {
  const domain = process.env.SHOPIFY_STORE_DOMAIN;
  const version = process.env.SHOPIFY_API_VERSION || "2024-10";
  if (!domain) {
    throw new Error("SHOPIFY_STORE_DOMAIN not configured");
  }
  // Self-refreshing (see tokenService.ts) — never goes stale, no manual
  // token rotation needed. SHOPIFY_ADMIN_ACCESS_TOKEN is no longer read.
  const token = await getShopifyAccessToken();
  return { domain, token, version };
}

/** Extracts page_info from the `rel="next"` entry of Shopify's cursor-pagination Link header, if present. */
function parseNextPageInfo(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(",")) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) {
      try {
        return new URL(match[1]).searchParams.get("page_info");
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Mirrors the original shopifyFetch's implicit `any` (raw Shopify REST JSON) so existing callers are unaffected. */
// Shopify's REST Admin API allows ~2 requests/second per app+shop. Nothing
// in this client paced calls to that, so any burst (the watermark feature's
// per-image fetch+upload+reposition+delete sequence in particular) hit 429s
// routinely -- previously only ever handled ad hoc, per call site (see
// app/api/shopify/dedupe-product-images/route.ts's own retry loop). Centralizing
// the retry here means every caller gets it for free, watermarking included.
// A later change shortened this to 2 attempts / 500ms on the theory that a
// slow, heavily-retrying webhook handler was causing Shopify to redeliver
// the same webhook and compound the load. That didn't hold up: the same
// 429 volume continued after the change, meaning ordinary, previously
// self-recovering throttling (absorbed silently by the old 5-attempt/5s
// backoff) was now surfacing as visible failures instead, because 2
// attempts capped at 500ms is far less slack. Reverted to the original,
// more patient retry — slower to give up, but materially more resilient.
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_BASE_DELAY_MS = 1000;

async function shopifyFetchRaw(path: string, init?: RequestInit): Promise<{ data: any; nextPageInfo: string | null }> {
  const { domain, version, token: initialToken } = await config();
  let token = initialToken;
  let retriedAuth = false;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://${domain}/admin/api/${version}${path}`, {
      ...init,
      headers: {
        "X-Shopify-Access-Token": token,
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });
    if (res.status === 401 && !retriedAuth) {
      retriedAuth = true;
      await res.text().catch(() => {});
      token = await getShopifyAccessToken(token);
      continue;
    }
    if (res.status === 429 && attempt < RATE_LIMIT_MAX_ATTEMPTS - 1) {
      const retryAfterHeader = res.headers.get("retry-after");
      const retryAfterMs = retryAfterHeader ? Math.ceil(parseFloat(retryAfterHeader) * 1000) : RATE_LIMIT_BASE_DELAY_MS * (attempt + 1);
      await res.text().catch(() => {});
      await new Promise((r) => setTimeout(r, retryAfterMs));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Shopify API ${res.status}: ${body}`);
    }
    return { data: await res.json(), nextPageInfo: parseNextPageInfo(res.headers.get("link")) };
  }
}

async function shopifyFetch(path: string, init?: RequestInit) {
  const { data } = await shopifyFetchRaw(path, init);
  return data;
}

export async function getProduct(productId: string): Promise<ShopifyProduct> {
  const data = await shopifyFetch(`/products/${productId}.json`);
  return data.product as ShopifyProduct;
}

/** The shop's myshopify domain and its connected primary (custom) domain — to know which domain to verify for outgoing email. */
export async function getShopDomainInfo(): Promise<{ myshopifyDomain: string; primaryDomain: string | null }> {
  const shopData = await shopifyFetch("/shop.json");
  const shop = shopData.shop as { domain: string; myshopify_domain: string };
  return {
    myshopifyDomain: shop.myshopify_domain,
    primaryDomain: shop.domain && shop.domain !== shop.myshopify_domain ? shop.domain : null,
  };
}

/** The shop's plan name/display name — to know exactly which Shopify features (e.g. checkout branding, Plus-only APIs) are available. */
export async function getShopPlan(): Promise<{ planName: string; planDisplayName: string }> {
  const shopData = await shopifyFetch("/shop.json");
  const shop = shopData.shop as { plan_name: string; plan_display_name: string };
  return { planName: shop.plan_name, planDisplayName: shop.plan_display_name };
}

/** Creates a product (used by the Admin UI extension quick-create flow). */
export async function createProduct(product: Record<string, unknown>): Promise<ShopifyProduct> {
  const data = await shopifyFetch("/products.json", {
    method: "POST",
    body: JSON.stringify({ product }),
  });
  return data.product as ShopifyProduct;
}

/** Partial product update — only the fields present in `product` change. */
export async function updateProduct(productId: string, product: Record<string, unknown>): Promise<ShopifyProduct> {
  const data = await shopifyFetch(`/products/${productId}.json`, {
    method: "PUT",
    body: JSON.stringify({ product }),
  });
  return data.product as ShopifyProduct;
}

/** Shared by the products/create and products/update webhooks — a product is only worth acting on once it's actually sellable. */
export function hasPositiveInventory(product: { variants: { inventory_management: string | null; inventory_quantity: number }[] }): boolean {
  return product.variants.some((v) => v.inventory_management && v.inventory_quantity > 0);
}

let cachedPrimaryLocationId: number | null = null;

/** The shop's primary fulfillment location — needed for inventory_levels/set.json (REST has no per-variant "just set the stock" endpoint; it's always location-scoped). Cached for the process lifetime — a shop practically never changes its primary location. */
export async function getPrimaryLocationId(): Promise<number> {
  if (cachedPrimaryLocationId !== null) return cachedPrimaryLocationId;
  const data = await shopifyFetch("/locations.json");
  const locations = data.locations as { id: number; active: boolean; legacy?: boolean }[];
  const primary = locations.find((l) => l.active) ?? locations[0];
  if (!primary) throw new Error("Geen enkele Shopify-locatie gevonden — kan voorraad niet instellen.");
  cachedPrimaryLocationId = primary.id;
  return primary.id;
}

/**
 * Sets the ABSOLUTE stock level for one variant at the shop's primary
 * location. Unlike product create (where variants[0].inventory_quantity on
 * the initial POST works fine), REST's product UPDATE endpoint silently
 * ignores inventory_quantity — stock changes after creation always need
 * this separate, location-scoped endpoint.
 */
export async function setInventoryQuantity(inventoryItemId: number, quantity: number): Promise<void> {
  const locationId = await getPrimaryLocationId();
  await shopifyFetch("/inventory_levels/set.json", {
    method: "POST",
    body: JSON.stringify({ location_id: locationId, inventory_item_id: inventoryItemId, available: Math.max(0, quantity) }),
  });
}

/**
 * Lists products, paging through the REST collection so callers can scan the
 * whole catalogue instead of silently stopping at one 250-item page.
 */
export async function listProducts(limit = 50): Promise<ShopifyProduct[]> {
  const pageSize = Math.min(Math.max(limit, 1), 250);
  const all: ShopifyProduct[] = [];
  // Shopify removed numbered (?page=N) pagination from the REST Admin API —
  // only cursor-based page_info (from the Link response header) works now.
  let pageInfo: string | null = null;
  let iterations = 0;

  while (all.length < limit) {
    const path = pageInfo ? `/products.json?limit=${pageSize}&page_info=${encodeURIComponent(pageInfo)}` : `/products.json?limit=${pageSize}`;
    const { data, nextPageInfo } = await shopifyFetchRaw(path);
    const batch = ((data as { products?: ShopifyProduct[] }).products as ShopifyProduct[]) || [];
    all.push(...batch);
    iterations += 1;
    if (!nextPageInfo || batch.length < pageSize) break;
    pageInfo = nextPageInfo;
    if (iterations > 50) break; // hard safety valve: 12.500 products
  }

  return all.slice(0, limit);
}

export async function getProductMetafields(productId: string): Promise<ShopifyMetafield[]> {
  const data = await shopifyFetch(`/products/${productId}/metafields.json?limit=250&namespace=${MKT_NAMESPACE}`);
  return data.metafields as ShopifyMetafield[];
}

/** All metafields for a product (all namespaces) — used for product identity resolution. */
export async function getAllProductMetafields(productId: string): Promise<ShopifyMetafield[]> {
  const data = await shopifyFetch(`/products/${productId}/metafields.json?limit=250`);
  return data.metafields as ShopifyMetafield[];
}

const CONDITION_CORRECTION_NOTICE = /^[ \t]*LET OP[ \t]*[—–-][ \t]*controleer:[ \t]*Conditie was '[^'\r\n]+' \(ongeldig\)[ \t]*[—–-][ \t]*gecorrigeerd naar '[^'\r\n]+' op basis van titel\.[ \t]*(?:\r?\n|$)/gim;

function toProductFields(fields: Array<{ key: string; value: string | number | boolean }>): Record<string, string> {
  const values: Record<string, string> = {};
  for (const { key, value } of fields) {
    if (key === "cosmetic_notes") {
      const cleaned = String(value).replace(CONDITION_CORRECTION_NOTICE, "").trim();
      if (cleaned) values[key] = cleaned;
    } else {
      values[key] = String(value);
    }
  }
  return values;
}

/** Returns the storefront-facing `custom` namespace fields (condition, battery_percentage, warranty_months, …) the theme reads — as a flat key/value map. */
export async function getCustomFields(productId: string): Promise<Record<string, string>> {
  const data = await shopifyFetch(`/products/${productId}/metafields.json?limit=250&namespace=custom`);
  return toProductFields(data.metafields as ShopifyMetafield[]);
}

/** Sets a product's "Page title" / "Meta description" SEO fields (Admin → product → Search engine listing). */
export async function setProductSeo(productId: string, seoTitle: string, seoDescription: string): Promise<void> {
  await shopifyFetch(`/products/${productId}.json`, {
    method: "PUT",
    body: JSON.stringify({
      product: {
        id: Number(productId),
        metafields_global_title_tag: seoTitle,
        metafields_global_description_tag: seoDescription,
      },
    }),
  });
}

/** Returns the structured fields (app-reserved `mkt` namespace) as a flat key/value map. */
/**
 * Reads structured field data for Marktplaats/GoedGeplaatst validation and
 * mapping. Merges the app-reserved MKT_NAMESPACE (what Quick Create writes)
 * with the storefront `custom` namespace (what spec-value.liquid reads, and
 * the ONLY namespace a merchant can fill in directly via Shopify Admin's own
 * metafield editor — app-reserved namespaces aren't editable there). This
 * used to read MKT_NAMESPACE only, so a product created via Shopify's native
 * "Nieuw product" form — where model/storage/color/condition can only ever
 * land in `custom` — always looked like it was missing every required field,
 * even with all of them visibly filled in in Admin. Confirmed live: GoedGe-
 * plaatst's auto-concept-ad rejected such a product as "Ontbreekt: Model,
 * Opslag (GB), Kleur, Conditie" despite all four being set under `custom`.
 * `custom` wins on overlap, matching the theme's own existing precedence.
 */
export async function getStructuredFields(productId: string): Promise<Record<string, string>> {
  const [mktFields, customFields] = await Promise.all([getProductMetafields(productId), getCustomFields(productId)]);
  return { ...toProductFields(mktFields), ...customFields };
}

export async function setStructuredField(productId: string, key: string, value: string, type = "single_line_text_field") {
  return shopifyFetch(`/products/${productId}/metafields.json`, {
    method: "POST",
    body: JSON.stringify({ metafield: { namespace: MKT_NAMESPACE, key, value, type } }),
  });
}

/**
 * Upserts a batch of metafields across namespaces (used by the quick-create
 * flow to write `mkt` + the storefront `custom` mirror in one pass). Reads the
 * product's metafields once and PUTs existing namespace/key pairs instead of
 * POSTing duplicates (namespaces without a definition allow duplicates).
 */
export async function setProductMetafields(productId: string, writes: MetafieldWrite[]): Promise<void> {
  if (writes.length === 0) return;
  const existing = await getAllProductMetafields(productId);
  const byPair = new Map(existing.map((m) => [`${m.namespace}.${m.key}`, m] as const));

  for (const write of writes) {
    const current = byPair.get(`${write.namespace}.${write.key}`);
    // A metafield write on a product also fires a fresh products/update
    // webhook delivery from Shopify. autoSyncCatalogCondition (lib/catalog/
    // autoSync.ts) runs on every such delivery and always wrote here
    // unconditionally — write -> new webhook -> write -> new webhook,
    // forever, for any product this ever ran on. Confirmed live: a sustained
    // Shopify API 429 storm that a dedupe run touching 155 products kicked
    // off and which never settled on its own, long after that run finished.
    // Skipping a write that wouldn't change anything breaks the loop at its
    // source — the delivery it would have caused never happens.
    if (current?.id && String(current.value) === String(write.value)) continue;
    if (current?.id) {
      await shopifyFetch(`/products/${productId}/metafields/${current.id}.json`, {
        method: "PUT",
        body: JSON.stringify({
          metafield: { id: current.id, value: write.value, type: write.type },
        }),
      });
    } else {
      const res = await shopifyFetch(`/products/${productId}/metafields.json`, {
        method: "POST",
        body: JSON.stringify({
          metafield: {
            namespace: write.namespace,
            key: write.key,
            value: write.value,
            type: write.type,
          },
        }),
      });
      const created = (res as { metafield?: { id?: number } }).metafield;
      if (created?.id) {
        byPair.set(`${write.namespace}.${write.key}`, { ...write, id: created.id });
      }
    }
  }
}

/**
 * Upserts a single metafield on the SHOP itself (not a product/variant) —
 * used for store-wide values like the WebwinkelKeur rating, which the
 * theme can then read via `shop.metafields.custom.*` in Liquid without any
 * client-side API call.
 */
export async function setShopMetafield(namespace: string, key: string, value: string, type = "single_line_text_field"): Promise<void> {
  const existing = await shopifyFetch(`/metafields.json?namespace=${namespace}&key=${key}`);
  const current = (existing.metafields as ShopifyMetafield[] | undefined)?.[0];
  if (current?.id) {
    await shopifyFetch(`/metafields/${current.id}.json`, {
      method: "PUT",
      body: JSON.stringify({ metafield: { id: current.id, value, type } }),
    });
  } else {
    await shopifyFetch(`/metafields.json`, {
      method: "POST",
      body: JSON.stringify({ metafield: { namespace, key, value, type } }),
    });
  }
}

/**
 * Upserts a single metafield on a product VARIANT (not the product itself).
 * Needed for the Google Shopping `condition` attribute specifically — the
 * Google & YouTube sales channel app reads that from the variant's
 * `mm-google-shopping.condition` metafield, not a product-level one.
 */
export async function setVariantMetafield(variantId: number, namespace: string, key: string, value: string, type = "single_line_text_field"): Promise<void> {
  const data = await shopifyFetch(`/variants/${variantId}/metafields.json?limit=250`);
  const existing = (data.metafields as ShopifyMetafield[]).find((m) => m.namespace === namespace && m.key === key);

  // Same self-triggering-loop guard as setProductMetafields above — a
  // variant metafield write also fires a products/update webhook delivery.
  if (existing?.id && String(existing.value) === String(value)) return;

  if (existing?.id) {
    await shopifyFetch(`/variants/${variantId}/metafields/${existing.id}.json`, {
      method: "PUT",
      body: JSON.stringify({ metafield: { id: existing.id, value, type } }),
    });
  } else {
    await shopifyFetch(`/variants/${variantId}/metafields.json`, {
      method: "POST",
      body: JSON.stringify({ metafield: { namespace, key, value, type } }),
    });
  }
}

/** Uploads a new product image from raw bytes. Never touches existing images — used to add the generated "sold" image alongside the untouched original. */
export async function addProductImage(productId: string, imageBuffer: Buffer, filename: string): Promise<ShopifyImage> {
  const data = await shopifyFetch(`/products/${productId}/images.json`, {
    method: "POST",
    body: JSON.stringify({ image: { attachment: imageBuffer.toString("base64"), filename } }),
  });
  return data.image as ShopifyImage;
}

/** Moves one image to a given 1-based position; Shopify shifts the rest accordingly. */
export async function setImagePosition(productId: string, imageId: number, position: number): Promise<void> {
  await shopifyFetch(`/products/${productId}/images/${imageId}.json`, {
    method: "PUT",
    body: JSON.stringify({ image: { id: imageId, position } }),
  });
}

export async function deleteProductImage(productId: string, imageId: number): Promise<void> {
  await shopifyFetch(`/products/${productId}/images/${imageId}.json`, { method: "DELETE" });
}

export async function deleteProduct(productId: string): Promise<void> {
  await shopifyFetch(`/products/${productId}.json`, { method: "DELETE" });
}

export interface ShopifyPage {
  id: number;
  title: string;
  handle: string;
  template_suffix: string | null;
  body_html?: string;
}

/** Looks up a Shopify page (Online winkel → Pagina's) by its exact handle. Returns null if none exists. */
export async function getPageByHandle(handle: string): Promise<ShopifyPage | null> {
  const data = await shopifyFetch(`/pages.json?handle=${encodeURIComponent(handle)}`);
  const pages = (data.pages as ShopifyPage[]) || [];
  return pages[0] ?? null;
}

/**
 * Sets which theme template a page renders with (the "Thema-template" dropdown
 * in the page editor). `templateSuffix` is the template filename without the
 * "page." prefix/".json" suffix — e.g. "ons-verhaal" for templates/page.ons-verhaal.json.
 */
export async function setPageTemplate(pageId: number, templateSuffix: string): Promise<ShopifyPage> {
  const data = await shopifyFetch(`/pages/${pageId}.json`, {
    method: "PUT",
    body: JSON.stringify({ page: { id: pageId, template_suffix: templateSuffix } }),
  });
  return data.page as ShopifyPage;
}

/** Creates a new Shopify page (Online winkel → Pagina's) with the given title/handle/template. */
export async function createPage(
  title: string,
  handle: string,
  templateSuffix?: string,
  bodyHtml?: string
): Promise<ShopifyPage> {
  const data = await shopifyFetch(`/pages.json`, {
    method: "POST",
    body: JSON.stringify({
      page: { title, handle, template_suffix: templateSuffix ?? null, body_html: bodyHtml ?? null },
    }),
  });
  return data.page as ShopifyPage;
}

/** Updates an existing page's title/content/template (only the given fields are sent). */
export async function updatePage(
  pageId: number,
  fields: { title?: string; bodyHtml?: string; templateSuffix?: string }
): Promise<ShopifyPage> {
  const data = await shopifyFetch(`/pages/${pageId}.json`, {
    method: "PUT",
    body: JSON.stringify({
      page: {
        id: pageId,
        ...(fields.title !== undefined ? { title: fields.title } : {}),
        ...(fields.bodyHtml !== undefined ? { body_html: fields.bodyHtml } : {}),
        ...(fields.templateSuffix !== undefined ? { template_suffix: fields.templateSuffix } : {}),
      },
    }),
  });
  return data.page as ShopifyPage;
}

// --- Blog articles (content engine / GEO blog) ---

export interface ShopifyBlog {
  id: number;
  title: string;
  handle: string;
}

export interface ShopifyArticle {
  id: number;
  blog_id: number;
  title: string;
  handle: string;
  author: string;
  body_html: string;
  summary_html: string | null;
  tags: string;
  published: boolean;
  published_at: string | null;
}

/** Finds the shop's blog by handle (e.g. "kennisbank"), or the first blog if handle is omitted. */
export async function getOrCreateBlog(handle: string, title: string): Promise<ShopifyBlog> {
  const data = await shopifyFetch(`/blogs.json`);
  const existing = (data.blogs as ShopifyBlog[]).find((b) => b.handle === handle);
  if (existing) return existing;
  const created = await shopifyFetch(`/blogs.json`, {
    method: "POST",
    body: JSON.stringify({ blog: { title, handle } }),
  });
  return created.blog as ShopifyBlog;
}

/**
 * Creates a blog article. ALWAYS `published: false` unless the caller
 * explicitly passes `published: true` — the content engine's own
 * safety gate (content_engine_settings.automation_enabled) decides that,
 * never this client function on its own.
 */
export async function createBlogArticle(
  blogId: number,
  fields: {
    title: string;
    handle?: string;
    bodyHtml: string;
    summaryHtml?: string;
    author?: string;
    tags?: string;
    seoTitle?: string;
    seoDescription?: string;
    published?: boolean;
    /** Branded cover image, as a PNG buffer — composited by lib/contentEngine/coverImage.ts, never a raw/unbranded upload. */
    coverImage?: Buffer;
  }
): Promise<ShopifyArticle> {
  const data = await shopifyFetch(`/blogs/${blogId}/articles.json`, {
    method: "POST",
    body: JSON.stringify({
      article: {
        title: fields.title,
        handle: fields.handle,
        body_html: fields.bodyHtml,
        summary_html: fields.summaryHtml ?? null,
        author: fields.author ?? "Redactie ISelectStore",
        tags: fields.tags ?? "",
        ...(fields.coverImage
          ? { image: { attachment: fields.coverImage.toString("base64"), filename: `${fields.handle || "cover"}.png` } }
          : {}),
        published: fields.published === true,
        metafields_global_title_tag: fields.seoTitle,
        metafields_global_description_tag: fields.seoDescription,
      },
    }),
  });
  return data.article as ShopifyArticle;
}

export async function publishBlogArticle(blogId: number, articleId: number): Promise<ShopifyArticle> {
  const data = await shopifyFetch(`/blogs/${blogId}/articles/${articleId}.json`, {
    method: "PUT",
    body: JSON.stringify({ article: { id: articleId, published: true } }),
  });
  return data.article as ShopifyArticle;
}

/** Replaces an existing article's cover image (e.g. after a cover-design change). Never touches published state. */
export async function updateArticleImage(blogId: number, articleId: number, imageBuffer: Buffer, filename: string): Promise<ShopifyArticle> {
  const data = await shopifyFetch(`/blogs/${blogId}/articles/${articleId}.json`, {
    method: "PUT",
    body: JSON.stringify({ article: { id: articleId, image: { attachment: imageBuffer.toString("base64"), filename } } }),
  });
  return data.article as ShopifyArticle;
}

export interface ShopifyTheme {
  id: number;
  name: string;
  role: string;
}

/** The theme currently marked "Live" in Online winkel → Thema's. */
export async function getMainTheme(): Promise<ShopifyTheme> {
  const data = await shopifyFetch(`/themes.json`);
  const themes = (data.themes as ShopifyTheme[]) || [];
  const main = themes.find((t) => t.role === "main");
  if (!main) throw new Error("Geen live ('main') thema gevonden.");
  return main;
}

/** All themes on the shop (id, name, role) — diagnostic: is the GitHub-connected theme actually the live one? */
export async function listThemes(): Promise<ShopifyTheme[]> {
  const data = await shopifyFetch(`/themes.json`);
  return (data.themes as ShopifyTheme[]) || [];
}

export interface ShopifyThemeAsset {
  key: string;
  content_type: string;
  size: number;
  checksum: string | null;
}

/** Lists every file key in a given theme (e.g. to diff the live theme against the GitHub-synced copy). */
export async function listThemeAssets(themeId: number): Promise<ShopifyThemeAsset[]> {
  const data = await shopifyFetch(`/themes/${themeId}/assets.json`);
  return (data.assets as ShopifyThemeAsset[]) || [];
}

/**
 * Raw asset read, straight from Shopify's response shape (no lossy decode) —
 * needed to pull binary files (fonts, images) byte-for-byte when syncing the
 * live theme back to git; `getThemeAssetContent` below assumes UTF-8 text.
 */
export async function getThemeAssetRaw(themeId: number, key: string): Promise<{ value: string | null; attachment: string | null }> {
  const data = await shopifyFetch(`/themes/${themeId}/assets.json?asset[key]=${encodeURIComponent(key)}`);
  const asset = data.asset as { value?: string; attachment?: string } | undefined;
  if (!asset) throw new Error(`Asset "${key}" niet gevonden op thema ${themeId}.`);
  return { value: asset.value ?? null, attachment: asset.attachment ?? null };
}

/** Raw contents of one file (e.g. "templates/index.json") from a given theme, straight from Shopify — bypasses any GitHub-sync assumptions. */
export async function getThemeAssetContent(themeId: number, key: string): Promise<string> {
  const data = await shopifyFetch(`/themes/${themeId}/assets.json?asset[key]=${encodeURIComponent(key)}`);
  const asset = data.asset as { value?: string; attachment?: string } | undefined;
  if (!asset) throw new Error(`Asset "${key}" niet gevonden op thema ${themeId}.`);
  if (asset.value != null) return asset.value;
  if (asset.attachment != null) return Buffer.from(asset.attachment, "base64").toString("utf-8");
  throw new Error(`Asset "${key}" had geen leesbare inhoud.`);
}

/** Overwrites one file on a given theme with new text content (e.g. to push a JSON template GitHub-sync is skipping). */
export async function setThemeAssetContent(themeId: number, key: string, value: string): Promise<void> {
  await shopifyFetch(`/themes/${themeId}/assets.json`, {
    method: "PUT",
    body: JSON.stringify({ asset: { key, value } }),
  });
}

/** Raw GraphQL Admin API call — used for things the REST API doesn't cover (e.g. shop Files, used by image_picker theme settings). */
async function shopifyGraphQL<T = any>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const { domain, token, version } = await config();
  const send = (accessToken: string) => fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": accessToken, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  let res = await send(token);
  if (res.status === 401) {
    await res.text().catch(() => {});
    res = await send(await getShopifyAccessToken(token));
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Shopify GraphQL ${res.status}: ${body}`);
  }
  const json = (await res.json()) as { data?: T; errors?: unknown[] };
  if (json.errors && json.errors.length > 0) {
    throw new Error(`Shopify GraphQL errors: ${JSON.stringify(json.errors)}`);
  }
  return json.data as T;
}

/** Reads the storefront warranty field for the products on a paid order. */
export async function getProductWarrantyMonths(productIds: string[]): Promise<Map<string, number>> {
  const values = new Map<string, number>();
  for (let start = 0; start < productIds.length; start += 250) {
    const { nodes } = await shopifyGraphQL<{
      nodes: ({ legacyResourceId: string; warranty: { value: string } | null } | null)[];
    }>(`query InvoiceProductWarranties($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on Product {
          legacyResourceId
          warranty: metafield(namespace: "custom", key: "warranty_months") { value }
        }
      }
    }`, { ids: productIds.slice(start, start + 250).map(id => `gid://shopify/Product/${id}`) });
    for (const product of nodes) {
      const value = product?.warranty?.value.trim();
      if (product && value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
        values.set(product.legacyResourceId, Number(value));
      }
    }
  }
  return values;
}

/**
 * Fetches an order straight from Shopify so an invoice can be built on
 * demand for an order the orders/paid webhook never saw (placed before the
 * invoice feature existed, or missed). Shaped to match InvoiceSourceOrder
 * directly so callers can hand the result straight to createInvoiceFromOrder.
 */
export async function getOrderForInvoice(orderId: string): Promise<{
  adminGraphqlApiId: string;
  financialStatus: string;
  orderNumber: number;
  name: string;
  createdAt?: string;
  paymentGatewayNames?: string[];
  email?: string;
  currency: string;
  totalPrice: string;
  totalTax: string;
  billingAddress?: { name?: string; company?: string; address1?: string; address2?: string; zip?: string; city?: string; country?: string };
  shippingLines: { discountedPrice?: string; price: string }[];
  lineItems: { productId?: string | null; title: string; variantTitle?: string; quantity: number; price: string; giftCard?: boolean; taxable?: boolean }[];
} | null> {
  const data = await shopifyGraphQL<{
    order: {
      name: string;
      createdAt: string;
      currencyCode: string;
      displayFinancialStatus: string;
      totalPriceSet: { shopMoney: { amount: string } };
      totalTaxSet: { shopMoney: { amount: string } };
      email: string | null;
      paymentGatewayNames: string[];
      billingAddress: { name: string | null; company: string | null; address1: string | null; address2: string | null; zip: string | null; city: string | null; country: string | null } | null;
      shippingLines: { nodes: { discountedPriceSet: { shopMoney: { amount: string } }; originalPriceSet: { shopMoney: { amount: string } } }[] };
      lineItems: { nodes: { title: string; variantTitle: string | null; currentQuantity: number; isGiftCard: boolean; taxable: boolean; originalUnitPriceSet: { shopMoney: { amount: string } }; product: { legacyResourceId: string } | null }[] };
    } | null;
  }>(`query InvoiceOrder($id: ID!) {
    order(id: $id) {
      name
      createdAt
      currencyCode
      displayFinancialStatus
      totalPriceSet { shopMoney { amount } }
      totalTaxSet { shopMoney { amount } }
      email
      paymentGatewayNames
      billingAddress { name company address1 address2 zip city country }
      shippingLines(first: 10) {
        nodes { discountedPriceSet { shopMoney { amount } } originalPriceSet { shopMoney { amount } } }
      }
      lineItems(first: 100) {
        nodes {
          title
          variantTitle
          currentQuantity
          isGiftCard
          taxable
          originalUnitPriceSet { shopMoney { amount } }
          product { legacyResourceId }
        }
      }
    }
  }`, { id: orderId });

  const order = data.order;
  if (!order) return null;

  const orderNumberMatch = order.name.match(/\d+/);
  return {
    adminGraphqlApiId: orderId,
    financialStatus: order.displayFinancialStatus.toLowerCase(),
    orderNumber: orderNumberMatch ? Number(orderNumberMatch[0]) : NaN,
    name: order.name,
    createdAt: order.createdAt,
    paymentGatewayNames: order.paymentGatewayNames,
    email: order.email ?? undefined,
    currency: order.currencyCode,
    totalPrice: order.totalPriceSet.shopMoney.amount,
    totalTax: order.totalTaxSet.shopMoney.amount,
    billingAddress: order.billingAddress ? {
      name: order.billingAddress.name ?? undefined,
      company: order.billingAddress.company ?? undefined,
      address1: order.billingAddress.address1 ?? undefined,
      address2: order.billingAddress.address2 ?? undefined,
      zip: order.billingAddress.zip ?? undefined,
      city: order.billingAddress.city ?? undefined,
      country: order.billingAddress.country ?? undefined,
    } : undefined,
    shippingLines: order.shippingLines.nodes.map(line => ({
      discountedPrice: line.discountedPriceSet.shopMoney.amount,
      price: line.originalPriceSet.shopMoney.amount,
    })),
    // currentQuantity (ordered minus removed-via-order-edit) rather than the
    // original quantity — a line item removed from the order after it was
    // placed must drop off the invoice, not keep showing at its original
    // amount. A refund alone doesn't remove a line, so refunded-but-still-
    // on-the-order lines are correctly kept.
    lineItems: order.lineItems.nodes
      .filter(item => item.currentQuantity > 0)
      .map(item => ({
        productId: item.product?.legacyResourceId ?? null,
        title: item.title,
        variantTitle: item.variantTitle ?? undefined,
        quantity: item.currentQuantity,
        price: item.originalUnitPriceSet.shopMoney.amount,
        giftCard: item.isGiftCard,
        taxable: item.taxable,
      })),
  };
}

/**
 * Fetches everything the PostNL shipment feature needs for an order: the
 * shipping address (not billing — PostNL delivers there), a phone number
 * and e-mail for the delivery-code/SMS contact fields, and the current
 * (post-edit) line items with their value, mirroring getOrderForInvoice's
 * currentQuantity handling so a removed line doesn't inflate the insured
 * amount.
 */
export async function getOrderForShipment(orderId: string): Promise<{
  name: string;
  orderNumber: number;
  currency: string;
  financialStatus?: string;
  fulfillmentStatus: string;
  cancelled: boolean;
  test: boolean;
  shippingRates: string[];
  subtotal: string;
  totalTax: string;
  taxesIncluded: boolean;
  completeLineItems: boolean;
  email?: string;
  phone?: string;
  shippingAddress?: { name?: string; company?: string; address1?: string; address2?: string; zip?: string; city?: string; country?: string; countryCode?: string; phone?: string };
  lineItems: { title: string; quantity: number; price: string; giftCard?: boolean; requiresShipping?: boolean; imageUrl?: string }[];
} | null> {
  const data = await shopifyGraphQL<{
    order: {
      name: string;
      currencyCode: string;
      displayFinancialStatus: string | null;
      displayFulfillmentStatus: string;
      cancelledAt: string | null;
      test: boolean;
      taxesIncluded: boolean;
      currentSubtotalPriceSet: { shopMoney: { amount: string } };
      currentTotalTaxSet: { shopMoney: { amount: string } };
      shippingLines: { nodes: { title: string }[]; pageInfo: { hasNextPage: boolean } };
      email: string | null;
      phone: string | null;
      shippingAddress: { name: string | null; company: string | null; address1: string | null; address2: string | null; zip: string | null; city: string | null; country: string | null; countryCodeV2: string | null; phone: string | null } | null;
      lineItems: { pageInfo: { hasNextPage: boolean }; nodes: { title: string; variantTitle: string | null; currentQuantity: number; requiresShipping: boolean; isGiftCard: boolean; originalUnitPriceSet: { shopMoney: { amount: string } }; image: { url: string } | null; variant: { image: { url: string } | null } | null }[] };
    } | null;
  }>(`query ShipmentOrder($id: ID!) {
    order(id: $id) {
      name
      currencyCode
      displayFinancialStatus displayFulfillmentStatus cancelledAt test taxesIncluded
      currentSubtotalPriceSet { shopMoney { amount } }
      currentTotalTaxSet { shopMoney { amount } }
      shippingLines(first: 2) { nodes { title } pageInfo { hasNextPage } }
      email
      phone
      shippingAddress { name company address1 address2 zip city country countryCodeV2 phone }
      lineItems(first: 100) {
        pageInfo { hasNextPage }
        nodes {
          title variantTitle currentQuantity requiresShipping isGiftCard originalUnitPriceSet { shopMoney { amount } }
          image { url }
          variant { image { url } }
        }
      }
    }
  }`, { id: orderId });

  const order = data.order;
  if (!order) return null;

  const orderNumberMatch = order.name.match(/\d+/);
  return {
    name: order.name,
    orderNumber: orderNumberMatch ? Number(orderNumberMatch[0]) : NaN,
    currency: order.currencyCode,
    financialStatus: order.displayFinancialStatus ?? undefined,
    fulfillmentStatus: order.displayFulfillmentStatus,
    cancelled: Boolean(order.cancelledAt),
    test: order.test,
    shippingRates: order.shippingLines.pageInfo.hasNextPage ? [] : order.shippingLines.nodes.map(line => line.title),
    subtotal: order.currentSubtotalPriceSet.shopMoney.amount,
    totalTax: order.currentTotalTaxSet.shopMoney.amount,
    taxesIncluded: order.taxesIncluded,
    completeLineItems: !order.lineItems.pageInfo.hasNextPage,
    email: order.email ?? undefined,
    phone: order.phone ?? undefined,
    shippingAddress: order.shippingAddress ? {
      name: order.shippingAddress.name ?? undefined,
      company: order.shippingAddress.company ?? undefined,
      address1: order.shippingAddress.address1 ?? undefined,
      address2: order.shippingAddress.address2 ?? undefined,
      zip: order.shippingAddress.zip ?? undefined,
      city: order.shippingAddress.city ?? undefined,
      country: order.shippingAddress.country ?? undefined,
      countryCode: order.shippingAddress.countryCodeV2 ?? undefined,
      phone: order.shippingAddress.phone ?? undefined,
    } : undefined,
    lineItems: order.lineItems.nodes
      .filter(item => item.currentQuantity > 0)
      .map(item => ({
        title: [item.title, item.variantTitle].filter(Boolean).join(" · "),
        quantity: item.currentQuantity,
        price: item.originalUnitPriceSet.shopMoney.amount,
        giftCard: item.isGiftCard,
        requiresShipping: item.requiresShipping,
        imageUrl: item.variant?.image?.url ?? item.image?.url ?? undefined,
      })),
  };
}

/**
 * Creates a Shopify fulfillment for an order after a PostNL label has been
 * generated, writing the tracking number/URL so the customer (and staff)
 * can follow the shipment. notifyCustomer defaults to false to match the
 * PostNL build brief's "voorkom dubbele notificaties" requirement — PostNL's
 * own delivery-code flow already contacts the recipient.
 */
export async function createFulfillment(
  orderId: string,
  trackingNumber: string,
  trackingUrl: string,
  notifyCustomer: boolean
): Promise<{ id: string } | { error: string }> {
  const fulfillmentOrders = await shopifyGraphQL<{
    order: { fulfillmentOrders: { nodes: { id: string; status: string; lineItems: { nodes: { id: string; remainingQuantity: number }[] } }[] } } | null;
  }>(`query FulfillmentOrders($id: ID!) {
    order(id: $id) {
      fulfillmentOrders(first: 10) {
        nodes { id status lineItems(first: 100) { nodes { id remainingQuantity } } }
      }
    }
  }`, { id: orderId });

  const openOrders = fulfillmentOrders.order?.fulfillmentOrders.nodes.filter(node => node.status === "OPEN" || node.status === "IN_PROGRESS") ?? [];
  if (openOrders.length === 0) return { error: "Geen openstaande fulfillment order gevonden." };

  const data = await shopifyGraphQL<{
    fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: { message: string }[] };
  }>(`mutation CreateFulfillment($fulfillment: FulfillmentInput!) {
    fulfillmentCreate(fulfillment: $fulfillment) {
      fulfillment { id }
      userErrors { message }
    }
  }`, {
    fulfillment: {
      notifyCustomer,
      trackingInfo: { company: "PostNL", number: trackingNumber, url: trackingUrl },
      lineItemsByFulfillmentOrder: openOrders.map(node => ({
        fulfillmentOrderId: node.id,
        fulfillmentOrderLineItems: node.lineItems.nodes
          .filter(line => line.remainingQuantity > 0)
          .map(line => ({ id: line.id, quantity: line.remainingQuantity })),
      })),
    },
  });

  if (data.fulfillmentCreate.userErrors.length > 0) {
    return { error: data.fulfillmentCreate.userErrors.map(e => e.message).join(" ") };
  }
  if (!data.fulfillmentCreate.fulfillment) return { error: "Shopify gaf geen fulfillment terug." };
  return { id: data.fulfillmentCreate.fulfillment.id };
}

export async function getProductIdsWithStock(productIds: string[]): Promise<string[]> {
  const { nodes } = await shopifyGraphQL<{
    nodes: ({ legacyResourceId: string; totalInventory: number | null } | null)[];
  }>(`query SoldImageRestock($ids: [ID!]!) {
    nodes(ids: $ids) {
      ... on Product { legacyResourceId totalInventory }
    }
  }`, { ids: productIds.map((id) => `gid://shopify/Product/${id}`) });
  return nodes.flatMap((product) => product && (product.totalInventory ?? 0) > 0
    ? [product.legacyResourceId]
    : []);
}

export async function duplicateProductAsDraft(productId: string, title: string): Promise<
  { ok: true; id: string; adminUrl: string; warnings: string[] } | { ok: false; message: string }
> {
  const { productDuplicate } = await shopifyGraphQL<{
    productDuplicate: {
      newProduct: { id: string; legacyResourceId: string; status: string; source: { value: string } | null } | null;
      userErrors: { message: string }[];
    };
  }>(
    `mutation DuplicateDraft($id: ID!, $title: String!, $namespace: String!, $sourceKey: String!) {
      productDuplicate(productId: $id, newTitle: $title, newStatus: DRAFT, includeImages: true, synchronous: true) {
        newProduct { id legacyResourceId status source: metafield(namespace: $namespace, key: $sourceKey) { value } }
        userErrors { message }
      }
    }`,
    {
      id: `gid://shopify/Product/${productId}`, title,
      namespace: WOOCOMMERCE_SOURCE_NAMESPACE, sourceKey: WOOCOMMERCE_SOURCE_KEY,
    }
  );
  if (productDuplicate.userErrors.length) {
    return { ok: false, message: productDuplicate.userErrors.map(({ message }) => message).join(" ") };
  }
  const copy = productDuplicate.newProduct;
  if (!copy || copy.status !== "DRAFT") throw new Error("Shopify returned no confirmed draft copy");

  const warnings: string[] = [];
  if (copy.source?.value === WOOCOMMERCE_SOURCE_VALUE) {
    try {
      const { metafieldsDelete } = await shopifyGraphQL<{ metafieldsDelete: { userErrors: { message: string }[] } }>(
        `mutation ClearCopiedSource($id: ID!, $namespace: String!, $key: String!) {
          metafieldsDelete(metafields: [{ownerId: $id, namespace: $namespace, key: $key}]) {
            userErrors { message }
          }
        }`,
        { id: copy.id, namespace: WOOCOMMERCE_SOURCE_NAMESPACE, key: WOOCOMMERCE_SOURCE_KEY }
      );
      if (metafieldsDelete.userErrors.length) throw new Error(metafieldsDelete.userErrors[0].message);
    } catch (error) {
      console.error("Could not clear duplicate's BestBuyPhone source", error);
      warnings.push("De BestBuyPhone-markering kon niet worden verwijderd. Controleer het bronveld vóór je de kopie activeert.");
    }
  }

  try {
    const publicationId = await getOnlineStorePublicationId();
    if (!publicationId) throw new Error("Online Store publication not found");
    const { publishablePublish } = await shopifyGraphQL<{ publishablePublish: { userErrors: { message: string }[] } }>(
      `mutation SelectOnlineStore($id: ID!, $publicationId: ID!) {
        publishablePublish(id: $id, input: [{ publicationId: $publicationId }]) {
          userErrors { message }
        }
      }`,
      { id: copy.id, publicationId }
    );
    if (publishablePublish.userErrors.length) throw new Error(publishablePublish.userErrors[0].message);
  } catch (error) {
    console.error("Could not select Online Store for duplicate", error);
    warnings.push("Webshop kon niet automatisch worden geselecteerd. Vink het kanaal aan in Shopify.");
  }

  return {
    ok: true, id: copy.legacyResourceId, warnings,
    adminUrl: `https://${process.env.SHOPIFY_STORE_DOMAIN}/admin/products/${copy.legacyResourceId}`,
  };
}

const copyTitleSuffix = /\s*\((?:kopie|copy)\)\s*$/i;

export async function finalizeCopiedProductUrl(productId: string, title: string, publicUrl: string): Promise<string> {
  const handle = new URL(publicUrl).pathname.split("/").pop() ?? "";
  if (!/-(?:kopie|copy)(?:-\d+)?$/i.test(handle) && !copyTitleSuffix.test(title)) return publicUrl;

  const preferred = title.replace(copyTitleSuffix, "").split("/")[0].trim()
    .normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .slice(0, 180).replace(/^-+|-+$/g, "");
  const unique = `${preferred}-${productId}`;
  if (!preferred || handle === preferred || handle === unique) return publicUrl;

  const id = `gid://shopify/Product/${productId}`;
  const { product, target } = await shopifyGraphQL<{
    product: { title: string; handle: string; onlineStoreUrl: string | null } | null;
    target: { id: string } | null;
  }>(
    `query CopyStorefrontUrl($id: ID!, $handle: String!) {
      product(id: $id) { title handle onlineStoreUrl }
      target: productByIdentifier(identifier: { handle: $handle }) { id }
    }`, { id, handle: preferred }
  );
  if (!product?.onlineStoreUrl) throw new Error("Dit Shopify-product heeft geen openbare webshop-URL.");
  if (product.handle !== handle || product.title.trim() !== title.trim()) return product.onlineStoreUrl;

  const { productUpdate } = await shopifyGraphQL<{
    productUpdate: { product: { onlineStoreUrl: string | null } | null; userErrors: { message: string }[] };
  }>(
    `mutation SetCopyStorefrontUrl($product: ProductUpdateInput!) {
      productUpdate(product: $product) {
        product { onlineStoreUrl }
        userErrors { message }
      }
    }`, { product: { id, handle: target && target.id !== id ? unique : preferred, redirectNewHandle: true } }
  );
  if (productUpdate.userErrors.length) throw new Error(productUpdate.userErrors.map(({ message }) => message).join(" "));
  const confirmedUrl = productUpdate.product?.onlineStoreUrl;
  if (!confirmedUrl) throw new Error("Shopify bevestigde de nieuwe openbare webshop-URL niet.");
  return confirmedUrl;
}

export async function getListingModel(productId: string): Promise<{ productType: string; model: string }> {
  const { product } = await shopifyGraphQL<{
    product: { productType: string; custom: { value: string } | null; structured: { value: string } | null } | null;
  }>(
    `query ListingModel($id: ID!, $namespace: String!) {
      product(id: $id) {
        productType
        custom: metafield(namespace: "custom", key: "model") { value }
        structured: metafield(namespace: $namespace, key: "model") { value }
      }
    }`, { id: `gid://shopify/Product/${productId}`, namespace: MKT_NAMESPACE }
  );
  return { productType: product?.productType ?? "", model: product?.custom?.value ?? product?.structured?.value ?? "" };
}

interface ShopifyConnection<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface ListingVariant {
  legacyResourceId: string;
  price: string;
  compareAtPrice: string | null;
  inventoryQuantity: number | null;
  barcode: string | null;
  inventoryItem: { legacyResourceId: string; tracked: boolean };
}

interface ListingProduct {
  legacyResourceId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  descriptionHtml: string;
  productType: string;
  vendor: string;
  handle: string;
  onlineStoreUrl: string | null;
  status: string;
  tags: string[];
  seo: { title: string | null; description: string | null };
  images: ShopifyConnection<{ id: string; url: string }>;
  variants: ShopifyConnection<ListingVariant>;
  structured: ShopifyConnection<{ key: string; value: string }>;
  custom: ShopifyConnection<{ key: string; value: string }>;
}

export interface ShopifyListingData {
  product: ShopifyProduct;
  customFields: Record<string, string>;
  structuredFields: Record<string, string>;
  shop: { myshopifyDomain: string; primaryDomain: { host: string } | null };
}

const LISTING_CONNECTIONS = {
  images: "images(first: 25, after: $after) { nodes { id url } pageInfo { hasNextPage endCursor } }",
  variants: "variants(first: 10, after: $after) { nodes { legacyResourceId price compareAtPrice inventoryQuantity barcode inventoryItem { legacyResourceId tracked } } pageInfo { hasNextPage endCursor } }",
  structured: `structured: metafields(first: 40, after: $after, namespace: "${MKT_NAMESPACE}") { nodes { key value } pageInfo { hasNextPage endCursor } }`,
  custom: 'custom: metafields(first: 40, after: $after, namespace: "custom") { nodes { key value } pageInfo { hasNextPage endCursor } }',
};

async function readListingConnection<T>(
  id: string,
  key: keyof typeof LISTING_CONNECTIONS,
  firstPage: ShopifyConnection<T>
): Promise<T[]> {
  const nodes = [...firstPage.nodes];
  let page = firstPage;
  while (page.pageInfo.hasNextPage) {
    const after = page.pageInfo.endCursor;
    if (!after) throw new Error(`Shopify gaf geen cursor terug voor ${key} van ${id}.`);
    const data = await shopifyGraphQL<{ product: Record<typeof key, ShopifyConnection<T>> | null }>(
      `query ListingPage($id: ID!, $after: String!) { product(id: $id) { ${LISTING_CONNECTIONS[key]} } }`,
      { id, after }
    );
    if (!data.product) throw new Error(`Shopify-product ${id} niet gevonden.`);
    page = data.product[key];
    nodes.push(...page.nodes);
  }
  return nodes;
}

/** Loads the product and both metafield namespaces together for webhooks and listing previews. */
export async function getShopifyListingData(productId: string): Promise<ShopifyListingData> {
  const id = productId.startsWith("gid://shopify/Product/") ? productId : `gid://shopify/Product/${productId}`;
  const { product, shop } = await shopifyGraphQL<{ product: ListingProduct | null; shop: ShopifyListingData["shop"] }>(
    `query ProductForListing($id: ID!, $after: String) {
      shop { myshopifyDomain primaryDomain { host } }
      product(id: $id) {
        legacyResourceId title createdAt updatedAt descriptionHtml productType vendor handle onlineStoreUrl status tags seo { title description }
        ${Object.values(LISTING_CONNECTIONS).join("\n")}
      }
    }`,
    { id }
  );
  if (!product) throw new Error(`Shopify-product ${productId} niet gevonden.`);
  const [images, variants, structured, custom] = await Promise.all([
    readListingConnection(id, "images", product.images),
    readListingConnection(id, "variants", product.variants),
    readListingConnection(id, "structured", product.structured),
    readListingConnection(id, "custom", product.custom),
  ]);
  const customFields = toProductFields(custom);
  return {
    shop,
    customFields,
    structuredFields: { ...toProductFields(structured), ...customFields },
    product: {
      id: Number(product.legacyResourceId),
      title: product.title,
      created_at: product.createdAt,
      updated_at: product.updatedAt,
      product_type: product.productType,
      vendor: product.vendor,
      body_html: product.descriptionHtml,
      handle: product.handle,
      online_store_url: product.onlineStoreUrl ?? null,
      status: product.status.toLowerCase(),
      tags: product.tags.join(", "),
      metafields_global_title_tag: product.seo.title,
      metafields_global_description_tag: product.seo.description,
      images: images.map((image, index) => ({ id: Number(image.id.split("/").pop()), src: image.url, position: index + 1 })),
      variants: variants.map((variant) => ({
        id: Number(variant.legacyResourceId),
        price: variant.price,
        compare_at_price: variant.compareAtPrice,
        inventory_quantity: variant.inventoryQuantity ?? 0,
        inventory_management: variant.inventoryItem.tracked ? "shopify" : null,
        inventory_item_id: Number(variant.inventoryItem.legacyResourceId),
        barcode: variant.barcode,
      })),
    },
  };
}

export interface ShopifyDeliveryRate {
  id: string;
  name: string;
  priceAmount: string;
  priceCurrency: string;
}
export interface ShopifyDeliveryZone {
  id: string;
  name: string;
  methodDefinitions: ShopifyDeliveryRate[];
}
export interface ShopifyDeliveryProfile {
  id: string;
  name: string;
  zones: ShopifyDeliveryZone[];
}

/** Reads the shop's delivery profiles (zones + flat-rate shipping methods), to see what's already configured before changing anything. */
export async function getDeliveryProfiles(): Promise<ShopifyDeliveryProfile[]> {
  const data = await shopifyGraphQL<{
    deliveryProfiles: {
      edges: {
        node: {
          id: string;
          name: string;
          profileLocationGroups: {
            locationGroupZones: {
              edges: {
                node: {
                  zone: { id: string; name: string };
                  methodDefinitions: {
                    edges: { node: { id: string; name: string; rateProvider: { price?: { amount: string; currencyCode: string } } | null } }[];
                  };
                };
              }[];
            };
          }[];
        };
      }[];
    };
  }>(`
    query {
      deliveryProfiles(first: 20) {
        edges {
          node {
            id
            name
            profileLocationGroups {
              locationGroupZones(first: 20) {
                edges {
                  node {
                    zone { id name }
                    methodDefinitions(first: 20) {
                      edges {
                        node {
                          id
                          name
                          rateProvider {
                            ... on DeliveryRateDefinition { price { amount currencyCode } }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  `);

  return data.deliveryProfiles.edges.map((profileEdge) => ({
    id: profileEdge.node.id,
    name: profileEdge.node.name,
    zones: profileEdge.node.profileLocationGroups.flatMap((g) =>
      g.locationGroupZones.edges.map((z) => ({
        id: z.node.zone.id,
        name: z.node.zone.name,
        methodDefinitions: z.node.methodDefinitions.edges.map((m) => ({
          id: m.node.id,
          name: m.node.name,
          priceAmount: m.node.rateProvider?.price?.amount ?? "",
          priceCurrency: m.node.rateProvider?.price?.currencyCode ?? "",
        })),
      }))
    ),
  }));
}

/** Overwrites the price of one existing flat-rate shipping method (e.g. to set the standard €10,25 rate). */
export async function updateShippingRatePrice(profileId: string, methodDefinitionId: string, amount: string, currencyCode = "EUR"): Promise<void> {
  const data = await shopifyGraphQL<{
    deliveryProfileUpdate: { userErrors: { field: string[]; message: string }[] };
  }>(
    `
    mutation UpdateRate($id: ID!, $profile: DeliveryProfileInput!) {
      deliveryProfileUpdate(id: $id, profile: $profile) {
        userErrors { field message }
      }
    }
  `,
    {
      id: profileId,
      profile: {
        locationGroupsToUpdate: [
          {
            methodDefinitionsToUpdate: [
              {
                id: methodDefinitionId,
                rateDefinition: { price: { amount, currencyCode } },
              },
            ],
          },
        ],
      },
    }
  );
  const errors = data.deliveryProfileUpdate.userErrors;
  if (errors.length > 0) throw new Error(`Shopify deliveryProfileUpdate errors: ${JSON.stringify(errors)}`);
}

export interface CheckoutProfile {
  id: string;
  name: string;
  isPublished: boolean;
}

/** Lists the shop's checkout profiles — needed to target the published one when setting checkout branding (e.g. the logo). */
export async function getCheckoutProfiles(): Promise<CheckoutProfile[]> {
  const data = await shopifyGraphQL<{
    checkoutProfiles: { edges: { node: CheckoutProfile }[] };
  }>(`
    query {
      checkoutProfiles(first: 10) {
        edges { node { id name isPublished } }
      }
    }
  `);
  return data.checkoutProfiles.edges.map((e) => e.node);
}

/** Sets the logo shown in the checkout header, on the shop's published checkout profile. */
export async function setCheckoutLogo(mediaImageId: string): Promise<unknown> {
  const profiles = await getCheckoutProfiles();
  const profile = profiles.find((p) => p.isPublished) || profiles[0];
  if (!profile) throw new Error("Geen checkout-profiel gevonden.");

  const data = await shopifyGraphQL<{
    checkoutBrandingUpsert: { checkoutBranding: unknown; userErrors: { field: string[]; message: string }[] };
  }>(
    `mutation upsert($checkoutProfileId: ID!, $checkoutBrandingInput: CheckoutBrandingInput!) {
      checkoutBrandingUpsert(checkoutProfileId: $checkoutProfileId, checkoutBrandingInput: $checkoutBrandingInput) {
        checkoutBranding { designSystem { colors { global { brand } } } }
        userErrors { field message }
      }
    }`,
    {
      checkoutProfileId: profile.id,
      checkoutBrandingInput: {
        customizations: {
          header: {
            logo: { image: { mediaImageId } },
          },
        },
      },
    }
  );
  const errors = data.checkoutBrandingUpsert.userErrors;
  if (errors.length > 0) throw new Error(`checkoutBrandingUpsert errors: ${JSON.stringify(errors)}`);
  return data.checkoutBrandingUpsert.checkoutBranding;
}

/**
 * Uploads an image into the shop's Files library (Content → Files), the
 * source image_picker theme settings pick from. Staged-upload flow:
 * 1) ask Shopify for a signed upload URL, 2) PUT the bytes there,
 * 3) register the uploaded file as a MediaImage, 4) poll until Shopify
 * finishes processing it so we can return its final CDN url and the
 * "shopify://shop_images/<filename>" reference theme settings expect.
 */
export async function uploadShopImage(buffer: Buffer, filename: string, mimeType: string): Promise<{ id: string; url: string; shopifyReference: string }> {
  const staged = await shopifyGraphQL<{
    stagedUploadsCreate: { stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[]; userErrors: { message: string }[] };
  }>(
    `mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { message }
      }
    }`,
    { input: [{ resource: "IMAGE", filename, mimeType, fileSize: String(buffer.length), httpMethod: "POST" }] }
  );
  if (staged.stagedUploadsCreate.userErrors.length > 0) {
    throw new Error(`stagedUploadsCreate: ${JSON.stringify(staged.stagedUploadsCreate.userErrors)}`);
  }
  const target = staged.stagedUploadsCreate.stagedTargets[0];

  const form = new FormData();
  for (const p of target.parameters) form.append(p.name, p.value);
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
  const uploadRes = await fetch(target.url, { method: "POST", body: form });
  if (!uploadRes.ok) {
    throw new Error(`Staged upload PUT failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }

  const created = await shopifyGraphQL<{
    fileCreate: { files: { id: string; fileStatus: string; alt: string | null; preview?: { image?: { url: string } } }[]; userErrors: { message: string }[] };
  }>(
    `mutation fileCreate($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files { id fileStatus alt preview { image { url } } }
        userErrors { message }
      }
    }`,
    { files: [{ originalSource: target.resourceUrl, contentType: "IMAGE", alt: filename }] }
  );
  if (created.fileCreate.userErrors.length > 0) {
    throw new Error(`fileCreate: ${JSON.stringify(created.fileCreate.userErrors)}`);
  }
  const fileId = created.fileCreate.files[0].id;

  // Files process async — poll until Shopify finishes and gives us the final CDN url.
  let finalUrl: string | undefined;
  for (let attempt = 0; attempt < 10; attempt++) {
    const check = await shopifyGraphQL<{ node: { id: string; fileStatus: string; preview?: { image?: { url: string } } } | null }>(
      `query checkFile($id: ID!) { node(id: $id) { ... on MediaImage { id fileStatus preview { image { url } } } } }`,
      { id: fileId }
    );
    const status = check.node?.fileStatus;
    const url = check.node?.preview?.image?.url;
    if (status === "READY" && url) {
      finalUrl = url;
      break;
    }
    if (status === "FAILED") throw new Error(`Shopify kon de afbeelding niet verwerken (fileStatus FAILED): ${filename}`);
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (!finalUrl) throw new Error(`Afbeelding ${filename} was na 10 pogingen nog niet "READY" bij Shopify.`);

  return { id: fileId, url: finalUrl, shopifyReference: `shopify://shop_images/${filename}` };
}

/**
 * Uploads a video into the shop's Files library and returns its direct,
 * permanent CDN .mp4 URL — used instead of a theme "video" picker setting
 * (whose JSON-template reference format Shopify doesn't document), so the
 * theme can just play it with a plain &lt;video src&gt; tag.
 */
export async function uploadShopVideo(buffer: Buffer, filename: string, mimeType: string): Promise<{ id: string; url: string }> {
  const staged = await shopifyGraphQL<{
    stagedUploadsCreate: { stagedTargets: { url: string; resourceUrl: string; parameters: { name: string; value: string }[] }[]; userErrors: { message: string }[] };
  }>(
    `mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { message }
      }
    }`,
    { input: [{ resource: "VIDEO", filename, mimeType, fileSize: String(buffer.length), httpMethod: "POST" }] }
  );
  if (staged.stagedUploadsCreate.userErrors.length > 0) {
    throw new Error(`stagedUploadsCreate: ${JSON.stringify(staged.stagedUploadsCreate.userErrors)}`);
  }
  const target = staged.stagedUploadsCreate.stagedTargets[0];

  const form = new FormData();
  for (const p of target.parameters) form.append(p.name, p.value);
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);
  const uploadRes = await fetch(target.url, { method: "POST", body: form });
  if (!uploadRes.ok) {
    throw new Error(`Staged upload PUT failed (${uploadRes.status}): ${await uploadRes.text()}`);
  }

  const created = await shopifyGraphQL<{
    fileCreate: { files: { id: string; fileStatus: string }[]; userErrors: { message: string }[] };
  }>(
    `mutation fileCreate($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files { id fileStatus }
        userErrors { message }
      }
    }`,
    { files: [{ originalSource: target.resourceUrl, contentType: "VIDEO", alt: filename }] }
  );
  if (created.fileCreate.userErrors.length > 0) {
    throw new Error(`fileCreate: ${JSON.stringify(created.fileCreate.userErrors)}`);
  }
  const fileId = created.fileCreate.files[0].id;

  // Video processing (transcoding) takes longer than images — poll with a longer budget.
  let finalUrl: string | undefined;
  for (let attempt = 0; attempt < 45; attempt++) {
    const check = await shopifyGraphQL<{ node: { id: string; fileStatus: string; sources?: { url: string; mimeType: string }[] } | null }>(
      `query checkVideo($id: ID!) { node(id: $id) { ... on Video { id fileStatus sources { url mimeType } } } }`,
      { id: fileId }
    );
    const status = check.node?.fileStatus;
    const sources = check.node?.sources || [];
    const mp4Sources = sources.filter((s) => s.mimeType === "video/mp4");
    // Prefer the highest-quality mp4 rendition Shopify generated (url embeds "SD-480p" / "HD-720p" etc).
    const mp4 = mp4Sources.find((s) => s.url.includes("HD-")) || mp4Sources[0] || sources[0];
    if (status === "READY" && mp4?.url) {
      finalUrl = mp4.url;
      break;
    }
    if (status === "FAILED") throw new Error(`Shopify kon de video niet verwerken (fileStatus FAILED): ${filename}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!finalUrl) throw new Error(`Video ${filename} (id ${fileId}) was na 90s nog niet "READY" bij Shopify — probeer het statusendpoint later opnieuw met dit ID.`);

  return { id: fileId, url: finalUrl };
}

export interface ShopPolicy {
  id: string;
  type: string;
  title: string;
  body: string;
  url: string;
}

/** Reads the shop's built-in legal policies (Settings → Policies: refund/privacy/terms/shipping/legal notice). */
export async function getShopPolicies(): Promise<ShopPolicy[]> {
  const data = await shopifyGraphQL<{ shop: { shopPolicies: ShopPolicy[] } }>(
    `query { shop { shopPolicies { id type title body url } } }`
  );
  return data.shop.shopPolicies;
}

/**
 * Sets one of Shopify's built-in policy types (e.g. "TERMS_OF_SERVICE"), the
 * same fields as Instellingen → Beleid in the admin. This is a full replace of
 * that policy's body — callers should read getShopPolicies() first and decide
 * whether the existing content is worth keeping before calling this.
 */
export async function updateShopPolicy(type: string, bodyHtml: string): Promise<ShopPolicy> {
  const data = await shopifyGraphQL<{
    shopPolicyUpdate: { shopPolicy: ShopPolicy | null; userErrors: { field: string[]; message: string }[] };
  }>(
    `mutation UpdatePolicy($shopPolicy: ShopPolicyInput!) {
      shopPolicyUpdate(shopPolicy: $shopPolicy) {
        shopPolicy { id type title body url }
        userErrors { field message }
      }
    }`,
    { shopPolicy: { type, body: bodyHtml } }
  );
  const { shopPolicy, userErrors } = data.shopPolicyUpdate;
  if (userErrors.length > 0) {
    throw new Error(`Shopify shopPolicyUpdate errors: ${JSON.stringify(userErrors)}`);
  }
  if (!shopPolicy) throw new Error("shopPolicyUpdate gaf geen policy terug.");
  return shopPolicy;
}
