// High-level GoedGeplaatst operations used by the admin UI/API routes.
// Mock mode (no API key) is handled uniformly here: every function returns
// the same SHAPE of result in mock and live mode, with an explicit `mock`
// flag the UI must render clearly (never a real-looking "Verbonden" state —
// STAP 10).

import { query } from "../db";
import { finalizeCopiedProductUrl } from "../shopify/client";
import { isNewEnoughForPlacement } from "../shopify/placementCutoff";
import { getGoedgeplaatstConfig, isGoedgeplaatstMockMode, manufacturerConfigured } from "./config";
import { goedgeplaatstRequest, GoedgeplaatstApiError, GoedgeplaatstConfigError } from "./client";
import { getOutboundIp, OutboundIpResult } from "./outboundIp";
import {
  GoedgeplaatstAd,
  GoedgeplaatstCreateAdInput,
  GoedgeplaatstAddImagesInput,
  GoedgeplaatstAddImagesResult,
  GoedgeplaatstReplaceImagesInput,
  GoedgeplaatstCategoryAttributes,
  GoedgeplaatstCategoryGroup,
  GoedgeplaatstStatus,
  GoedgeplaatstUser,
} from "./types";
import { MOCK_CATEGORY_GROUPS, MOCK_USER, buildMockAd, buildMockStatus, generateMockAdId, getMockCategoryAttributes } from "./mock";
import { acceptsGoedgeplaatstCondition, AdMappingResult, ManualAdInput, ManualAttributeOverrides, buildAdPayloadFromShopifyPreview, buildManualAdPayload, formatGoedgeplaatstTitle } from "./mapper";
import { ProductPreview } from "../marktplaats/orchestrator";
import { logGoedgeplaatstSync } from "./logging";
import { POWERBANK_GOEDGEPLAATST_CATEGORY_ID } from "./categoryMap";

export type ConnectionState = "verbonden" | "niet_verbonden" | "sleutel_ontbreekt" | "ip_niet_toegestaan" | "api_fout";

export interface ConnectionStatusResult {
  mock: boolean;
  environment: "sandbox" | "production";
  state: ConnectionState;
  message: string;
  userIdConfigured: boolean;
  apiKeyConfigured: boolean;
  manufacturerConfigured: boolean;
  outboundIp: OutboundIpResult;
  checkedAt: string;
}

function ipLikelyNotWhitelisted(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes("ip") && (m.includes("whitelist") || m.includes("not allowed") || m.includes("niet toegestaan") || m.includes("forbidden") || m.includes("403"));
}

/**
 * Connection test — per STAP 4/STAP 3 uses a documented READ-ONLY endpoint
 * (GET /users/?useCache=0&page=1&itemsPerPage=1), never anything that could
 * create/modify/publish data.
 */
export async function testConnection(): Promise<ConnectionStatusResult> {
  const config = getGoedgeplaatstConfig();
  const outboundIp = await getOutboundIp();
  const checkedAt = new Date().toISOString();

  if (isGoedgeplaatstMockMode()) {
    return {
      mock: true,
      environment: config.environment,
      state: !config.apiKey ? "sleutel_ontbreekt" : "niet_verbonden",
      message: !config.apiKey
        ? "Geen API-sleutel ingesteld — dit is een GESIMULEERDE (mock) status, geen echte verbinding."
        : "GOEDGEPLAATST_USER_ID ontbreekt — dit is een GESIMULEERDE (mock) status, geen echte verbinding.",
      userIdConfigured: Boolean(config.userId),
      apiKeyConfigured: Boolean(config.apiKey),
      manufacturerConfigured: manufacturerConfigured(config.manufacturer),
      outboundIp,
      checkedAt,
    };
  }

  try {
    await goedgeplaatstRequest<GoedgeplaatstUser[]>("GET", "users/?useCache=0&page=1&itemsPerPage=1");
    await logGoedgeplaatstSync({ action: "connection_test", apiOperation: "GET /users/", result: "ok" });
    return {
      mock: false,
      environment: config.environment,
      state: "verbonden",
      message: `Echte, geverifieerde verbinding met GoedGeplaatst (${config.environment}).`,
      userIdConfigured: true,
      apiKeyConfigured: true,
      manufacturerConfigured: manufacturerConfigured(config.manufacturer),
      outboundIp,
      checkedAt,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const httpStatus = err instanceof GoedgeplaatstApiError ? err.httpStatus : undefined;
    await logGoedgeplaatstSync({ action: "connection_test", apiOperation: "GET /users/", result: "error", httpStatus, message });

    const state: ConnectionState = httpStatus === 403 || ipLikelyNotWhitelisted(message) ? "ip_niet_toegestaan" : "api_fout";
    return {
      mock: false,
      environment: config.environment,
      state,
      message,
      userIdConfigured: Boolean(config.userId),
      apiKeyConfigured: Boolean(config.apiKey),
      manufacturerConfigured: manufacturerConfigured(config.manufacturer),
      outboundIp,
      checkedAt,
    };
  }
}

export interface CategoriesResult {
  mock: boolean;
  groups: GoedgeplaatstCategoryGroup[];
}

export async function listCategories(): Promise<CategoriesResult> {
  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode()) {
    return { mock: true, groups: MOCK_CATEGORY_GROUPS };
  }
  const body: Record<string, unknown> = { locale: ["nl_NL"] };
  if (config.userId) body.userId = config.userId;
  const groups = await goedgeplaatstRequest<GoedgeplaatstCategoryGroup[]>("POST", "categories/", body);
  if (!groups.some((group) => group.categories.some((category) => category.categoryId === POWERBANK_GOEDGEPLAATST_CATEGORY_ID))) {
    // The userId filter only returns categories already used by this account.
    const extraGroups = await goedgeplaatstRequest<GoedgeplaatstCategoryGroup[]>("POST", "categories/", {
      locale: ["nl_NL"],
      categoryId: [POWERBANK_GOEDGEPLAATST_CATEGORY_ID],
    });
    for (const extra of extraGroups) {
      const group = groups.find((candidate) => candidate.groupId === extra.groupId);
      if (group) group.categories.push(...extra.categories);
      else groups.push(extra);
    }
  }
  return { mock: false, groups };
}

export interface AttributesResult {
  mock: boolean;
  categoryAttributes: GoedgeplaatstCategoryAttributes;
}

export async function listAttributesForCategory(categoryId: number): Promise<AttributesResult> {
  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode()) {
    return { mock: true, categoryAttributes: getMockCategoryAttributes(categoryId) };
  }
  const body: Record<string, unknown> = { categoryId: [categoryId], locale: ["nl_NL"] };
  if (config.userId) body.userId = config.userId;
  const data = await goedgeplaatstRequest<GoedgeplaatstCategoryAttributes[]>("POST", "attributes/", body);
  // Confirmed live (categoryId 1737): the API's response shape for this
  // endpoint is NOT stable across calls — without userId it returns ONE
  // data[] entry whose own `attributes` array already holds both the
  // "marktplaats" and "tweedehands" portal groups; WITH userId it instead
  // returns TWO separate data[] entries, one per portal, in reversed order
  // (tweedehands first). Taking data[0] silently dropped the marktplaats
  // group in the userId case.
  //
  // A LATER bug (confirmed live, categoryId 2110/iPad): merging every
  // portal's attribute groups together — relying on mapper.ts's
  // writable-filter to silently drop the unwanted portal's copy — only
  // worked for iPhone (categoryId 1737) by coincidence, because its
  // tweedehands "type" attribute happens to be writable:false there. iPad's
  // "model" is writable:true in BOTH portals, so merging kept two "model"
  // entries and GoedGeplaatst rejected the ad outright: "the following
  // attributes have been provided more than once". We only ever submit to
  // the "marktplaats" portal (see mapper.ts), so only that portal's
  // attribute group should ever be used — never merge portals.
  const allPortalGroups = data.flatMap((entry) => entry.attributes ?? []);
  const marktplaatsGroups = allPortalGroups.filter((g) => g.portal === "marktplaats");
  const categoryAttributes: GoedgeplaatstCategoryAttributes = {
    categoryId,
    // Defensive fallback to every group only if the API ever omits a
    // "marktplaats"-labeled group entirely (not observed live) — never as
    // the normal path, to avoid reintroducing the duplicate-portal bug.
    attributes: marktplaatsGroups.length > 0 ? marktplaatsGroups : allPortalGroups,
  };
  return { mock: false, categoryAttributes };
}

export interface CreateConceptAdParams {
  linkKey: string;
  shopifyProductId: string | null;
  categoryId: number;
  manual?: ManualAdInput;
  preview?: ProductPreview;
  /** Portal invulvelden (opdracht-punt 6) — delivery (altijd handmatig), ean (fallback als Shopify geen barcode heeft). */
  manualOverrides?: ManualAttributeOverrides;
  /**
   * Explicit, user-initiated override of the idempotency check (STAP 9's
   * guard is "no ACCIDENTAL duplicates from a double click/retry" — this is
   * a deliberate "opnieuw posten" action, e.g. after deleting the concept
   * ad directly in GoedGeplaatst to test the same product again). Still
   * only ever creates status="concept" ads, same as every other path here.
   */
  force?: boolean;
  /**
   * Skip the images step on a force-resync — used when only text/attribute
   * data changed (no new/changed photo), so a full content resync (title,
   * description, attributes) stays cheap and doesn't re-upload/replace
   * images that are already correct.
   */
  skipImages?: boolean;
  /**
   * On a force-resync of an already-linked ad, GET the live ad first and
   * skip the PUT (and the images step, and the caller's republish)
   * entirely when title/description/price/attributes are already
   * identical — see adContentUnchanged()'s own comment for why this
   * matters. Never applies to a genuine first-time creation (nothing to
   * compare against yet) or the manual "opnieuw posten" button, which
   * should always go through for real even when nothing changed.
   */
  skipIfUnchanged?: boolean;
}

export interface CreateConceptAdResult {
  mock: boolean;
  reused: boolean;
  adId: number;
  attributeStatuses: AdMappingResult["attributeStatuses"];
  missingMandatory: string[];
  imagesAdded: number;
  /**
   * False only when skipIfUnchanged found the live ad already matching and
   * skipped the PUT/images/publish entirely. Always true otherwise
   * (including every call that doesn't pass skipIfUnchanged), so existing
   * callers that never check this field keep their current behavior.
   */
  changed: boolean;
}

async function getExistingLink(linkKey: string, environment: string) {
  const rows = await query<{ goedgeplaatst_ad_id: string | null; concept_status: string; mock: boolean }>(
    "SELECT goedgeplaatst_ad_id, concept_status, mock FROM goedgeplaatst_product_link WHERE link_key = $1 AND environment = $2",
    [linkKey, environment]
  );
  return rows[0] ?? null;
}

async function upsertLink(params: {
  linkKey: string;
  environment: string;
  shopifyProductId: string | null;
  adId: number;
  conceptStatus: string;
  mock: boolean;
  lastError?: string | null;
  /** The attribute key/value pairs we actually sent in POST /ads/ — stored so verifyAd (STAP 7/8) can diff against what GET /ads/ confirms was saved, without re-deriving the mapping. */
  sentAttributes?: { key: string; label: string; value: string | number }[];
}) {
  await query(
    `INSERT INTO goedgeplaatst_product_link (link_key, environment, shopify_product_id, goedgeplaatst_ad_id, concept_status, mock, last_sync_at, last_error, sent_attributes)
     VALUES ($1,$2,$3,$4,$5,$6, now(), $7, $8)
     ON CONFLICT (link_key, environment) DO UPDATE SET
       shopify_product_id = EXCLUDED.shopify_product_id,
       goedgeplaatst_ad_id = EXCLUDED.goedgeplaatst_ad_id,
       concept_status = EXCLUDED.concept_status,
       mock = EXCLUDED.mock,
       last_sync_at = now(),
       last_error = EXCLUDED.last_error,
       sent_attributes = COALESCE(EXCLUDED.sent_attributes, goedgeplaatst_product_link.sent_attributes),
       updated_at = now()`,
    [
      params.linkKey,
      params.environment,
      params.shopifyProductId,
      String(params.adId),
      params.conceptStatus,
      params.mock,
      params.lastError ?? null,
      params.sentAttributes ? JSON.stringify(params.sentAttributes) : null,
    ]
  );
}

function existingAdAttributes(ad: GoedgeplaatstAd) {
  return ad.attributes?.map(({ portal, locale, attributes, values }) => ({
    portal,
    locale,
    values: (attributes ?? values ?? []).map(({ key, value }) => ({ key, value })),
  })) ?? [];
}

/** Sorted "key=value" pairs for the marktplaats/nl_NL group — order-independent comparison. */
function marktplaatsValuesFingerprint(groups: { portal: string; locale: string; values: { key: string; value: string | number }[] }[]): string {
  const group = groups.find((g) => g.portal === "marktplaats" && g.locale === "nl_NL");
  return (group?.values ?? [])
    .map((v) => `${v.key}=${v.value}`)
    .sort()
    .join("|");
}

/**
 * True when a fresh `mapping.payload` is content-identical to the live ad
 * GoedGeplaatst already has stored — title, description, price and every
 * marktplaats attribute. Used to skip a PUT (and, more importantly, the
 * paid republish that follows it) when nothing actually changed, so a
 * periodic reconciliation pass doesn't re-publish every linked ad on every
 * run regardless of whether its Shopify product was touched — confirmed
 * live: doing that drained the GoedGeplaatst account's wallet budget within
 * hours ("insufficient means" on nearly every subsequent publish attempt).
 */
function adContentUnchanged(ad: GoedgeplaatstAd, payload: GoedgeplaatstCreateAdInput): boolean {
  if (ad.title !== payload.title) return false;
  if ((ad.description ?? "") !== (payload.description ?? "")) return false;
  if (ad.price?.price !== payload.price.price) return false;
  return marktplaatsValuesFingerprint(existingAdAttributes(ad)) === marktplaatsValuesFingerprint(payload.attributes);
}

async function updateExistingAd(
  ad: GoedgeplaatstAd,
  userId: number,
  patch: { title?: string; attributes?: ReturnType<typeof existingAdAttributes>; price?: { model: string; price: number } }
) {
  if (!ad.price) throw new GoedgeplaatstConfigError("GoedGeplaatst gaf de bestaande advertentieprijs niet terug.");
  const { model, price, minimumBid, shippingCosts, retailPrice } = ad.price;
  await goedgeplaatstRequest("PUT", `ads/${ad.adId}`, {
    adId: ad.adId,
    userId,
    externalAdId: ad.externalAdId ?? undefined,
    status: ad.status,
    type: ad.type,
    title: ad.title,
    description: ad.description,
    categoryId: ad.categoryId,
    contactId: ad.contactId ?? undefined,
    folderId: ad.folderId ?? undefined,
    imagetext: ad.imagetext ?? undefined,
    url: ad.url ?? undefined,
    misc: ad.misc ?? undefined,
    price: { model, price, minimumBid, shippingCosts, retail: retailPrice || undefined },
    attributes: existingAdAttributes(ad),
    ...patch,
  });
}

const confirmedConditions = new Map<number, { value: string; updatedAt: number }>();
const pendingConditionRefreshes = new Set<number>();

export async function syncPublishedAdCondition(productId: string, value: string, updatedAt: number): Promise<void> {
  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode() || !config.userId || !config.allowPublish) return;

  const link = await getLinkForShopifyProduct(productId);
  const adId = Number(link?.goedgeplaatst_ad_id);
  if (!link || link.mock || !Number.isSafeInteger(adId) || adId <= 0) return;

  const confirmed = confirmedConditions.get(adId);
  if (confirmed && updatedAt < confirmed.updatedAt) return;
  if (confirmed?.value === value && !pendingConditionRefreshes.has(adId)) {
    confirmed.updatedAt = updatedAt;
    return;
  }
  const ads = await goedgeplaatstRequest<GoedgeplaatstAd[]>("GET", `ads/?adId=${adId}&userId=${config.userId}&useCache=0`);
  const ad = ads.find((candidate) => candidate.adId === adId && String(candidate.externalAdId) === productId);
  if (!ad || (ad.status !== "active" && ad.status !== "concept")) return;

  const groups = existingAdAttributes(ad);
  const portalAttributes = groups.find((group) => group.portal === "marktplaats" && group.locale === "nl_NL");
  const current = portalAttributes?.values.find((attribute) => attribute.key === "condition")?.value;
  if (current !== value || pendingConditionRefreshes.has(adId)) {
    const response = await goedgeplaatstRequest<GoedgeplaatstStatus | GoedgeplaatstStatus[]>(
      "GET", `status/${config.userId}/${adId}`
    );
    const status = (Array.isArray(response) ? response : [response]).find((row) => row.adId === adId);
    if (!status?.portals?.some((row) => row.portal === "marktplaats" && row.publish.online)) return;

    if (current !== value) {
      const { categoryAttributes } = await listAttributesForCategory(ad.categoryId);
      const condition = categoryAttributes.attributes
        .find((group) => group.portal === "marktplaats")?.attributes.find((attribute) => attribute.key === "condition");
      if (!acceptsGoedgeplaatstCondition(condition, value)) return;
      const values = (portalAttributes?.values ?? []).filter((attribute) => attribute.key !== "condition");
      values.push({ key: "condition", value });
      if (portalAttributes) portalAttributes.values = values;
      else groups.push({ portal: "marktplaats", locale: "nl_NL", values });
      await updateExistingAd(ad, config.userId, { attributes: groups });
      pendingConditionRefreshes.add(adId);
    }
    await goedgeplaatstRequest("PUT", "publish/", { userId: config.userId, adId, portal: "marktplaats" });
    pendingConditionRefreshes.delete(adId);
    await logGoedgeplaatstSync({ shopifyProductId: productId, goedgeplaatstAdId: adId, action: "sync_published_condition", result: "ok", message: value });
  }

  confirmedConditions.delete(adId);
  confirmedConditions.set(adId, { value, updatedAt });
  if (confirmedConditions.size > 500) {
    const oldest = confirmedConditions.keys().next().value;
    if (oldest !== undefined) confirmedConditions.delete(oldest);
  }
}

// Remember the most recently confirmed title for active webhook traffic.
// After a restart or eviction, the next update checks the remote concept.
const confirmedConceptTitles = new Map<number, { title: string; updatedAt: number }>();

export async function syncConceptTitle(product: { id: number; title: string; created_at?: string; updated_at?: string; status?: string }): Promise<void> {
  if (product.status !== "active") return;
  if (!isNewEnoughForPlacement(product.created_at)) return;

  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode() || !config.userId) return;

  const linkKey = `shopify:${product.id}`;
  const link = await getExistingLink(linkKey, config.environment);
  const adId = Number(link?.goedgeplaatst_ad_id);
  if (!link || link.mock || link.concept_status !== "concept" || !Number.isSafeInteger(adId) || adId <= 0) return;

  const title = formatGoedgeplaatstTitle(product.title);
  if (title.length < 5) return;
  const updatedAt = Date.parse(product.updated_at ?? "") || 0;
  const cached = confirmedConceptTitles.get(adId);
  if (cached && updatedAt < cached.updatedAt) return;

  if (cached?.title !== title) {
    const ads = await goedgeplaatstRequest<GoedgeplaatstAd[]>("GET", `ads/?adId=${adId}&userId=${config.userId}`);
    const ad = ads.find((candidate) => candidate.adId === adId);
    if (!ad || ad.status !== "concept") return;
    if (ad.title !== title) {
      await updateExistingAd(ad, config.userId, { title });
      await logGoedgeplaatstSync({
        linkKey,
        shopifyProductId: String(product.id),
        goedgeplaatstAdId: adId,
        action: "sync_concept_title",
        apiOperation: "PUT /ads/",
        result: "ok",
      });
    }
  }

  confirmedConceptTitles.delete(adId);
  confirmedConceptTitles.set(adId, { title, updatedAt });
  if (confirmedConceptTitles.size > 500) {
    const oldest = confirmedConceptTitles.keys().next().value;
    if (oldest !== undefined) confirmedConceptTitles.delete(oldest);
  }
}


// Remember the most recently confirmed price (in cents) for active webhook
// traffic, same caching shape as confirmedConceptTitles above.
const confirmedConceptPrices = new Map<number, { cents: number; updatedAt: number }>();

/**
 * Mirrors syncConceptTitle exactly, but for price: a Shopify price edit
 * (e.g. Twan adjusting a listing's price) previously never reached
 * GoedGeplaatst at all — only the title did — so an already-synced ad kept
 * showing its original price forever, even after the real price changed.
 */
export async function syncConceptPrice(product: { id: number; variants: { price: string }[]; created_at?: string; updated_at?: string; status?: string }): Promise<void> {
  if (product.status !== "active") return;
  if (!isNewEnoughForPlacement(product.created_at)) return;

  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode() || !config.userId) return;

  const priceEuros = Number(product.variants?.[0]?.price);
  if (!Number.isFinite(priceEuros) || priceEuros <= 0) return;
  const cents = Math.round(priceEuros * 100);

  const linkKey = `shopify:${product.id}`;
  const link = await getExistingLink(linkKey, config.environment);
  const adId = Number(link?.goedgeplaatst_ad_id);
  if (!link || link.mock || link.concept_status !== "concept" || !Number.isSafeInteger(adId) || adId <= 0) return;

  const updatedAt = Date.parse(product.updated_at ?? "") || 0;
  const cached = confirmedConceptPrices.get(adId);
  if (cached && updatedAt < cached.updatedAt) return;

  if (cached?.cents !== cents) {
    const ads = await goedgeplaatstRequest<GoedgeplaatstAd[]>("GET", `ads/?adId=${adId}&userId=${config.userId}`);
    const ad = ads.find((candidate) => candidate.adId === adId);
    if (!ad || ad.status !== "concept") return;
    if (ad.price?.price !== cents) {
      await updateExistingAd(ad, config.userId, { price: { model: ad.price?.model ?? "fixed", price: cents } });
      await logGoedgeplaatstSync({
        linkKey,
        shopifyProductId: String(product.id),
        goedgeplaatstAdId: adId,
        action: "sync_concept_price",
        apiOperation: "PUT /ads/",
        result: "ok",
        message: `€${priceEuros.toFixed(2)}`,
      });
    }
  }

  confirmedConceptPrices.delete(adId);
  confirmedConceptPrices.set(adId, { cents, updatedAt });
  if (confirmedConceptPrices.size > 500) {
    const oldest = confirmedConceptPrices.keys().next().value;
    if (oldest !== undefined) confirmedConceptPrices.delete(oldest);
  }
}

/**
 * Creates a GoedGeplaatst concept advertisement (POST /ads/, status=concept
 * ONLY — never anything else), optionally adds images (PUT /images/<adId>),
 * and stores the shopify-product ↔ goedgeplaatst-adId link.
 *
 * IDEMPOTENCY (STAP 9): `linkKey` is the single source of truth. For a
 * Shopify-linked ad it is `shopify:<productId>` (one row per product+
 * environment); for the standalone manual test form it is
 * `manual:<client-generated-uuid>` that the client only regenerates when the
 * user explicitly resets the form. If a link already has an adId, we return
 * the EXISTING ad instead of creating a new one — repeated clicks (double
 * submit, retried request) can never create duplicate advertisements.
 */
// Explicit, one-off exception to the Dec 8 placement cutoff (2026-12-17):
// 20 products still active and in stock on the website, created before the
// cutoff, that were never posted anywhere else (confirmed not in the legacy
// WooCommerce feed either). Scoped to GoedGeplaatst only — Instagram's own
// cutoff check (lib/instagram/autoSync.ts) shares isNewEnoughForPlacement
// but is untouched by this set.
const CUTOFF_EXCEPTIONS = new Set([
  "16748067488135", "16748071584135", "16748080759175", "16748088164743", "16748098355591",
  "16748116705671", "16748135350663", "16748153405831", "16748159009159", "16748170609031",
  "16748172902791", "16748177555847", "16748227297671", "16748234211719", "16748243124615",
  "16761734103431", "16761770377607", "16771675029895", "16771675718023", "16771690365319",
]);

export async function createConceptAd(params: CreateConceptAdParams): Promise<CreateConceptAdResult> {
  if (params.shopifyProductId !== null && params.preview?.shopifyStatus !== "active") {
    throw new GoedgeplaatstConfigError("Zet het Shopify-product eerst op Actief voordat je het naar GoedGeplaatst stuurt.");
  }

  const config = getGoedgeplaatstConfig();
  const mock = isGoedgeplaatstMockMode();

  const existing = await getExistingLink(params.linkKey, config.environment);
  // A previous failed attempt (createConceptAd's own catch block below)
  // stores concept_status="error" with goedgeplaatst_ad_id="0" as a
  // placeholder — the string "0" is truthy, so checking goedgeplaatst_ad_id
  // alone treated every past failure as an already-existing ad forever,
  // silently blocking any retry (webhook or manual) unless force=true was
  // passed explicitly. Only a genuinely succeeded concept should short-circuit.
  const hasSucceededBefore = existing?.concept_status === "concept" && Number(existing.goedgeplaatst_ad_id) > 0;

  // The placement cutoff exists to stop an old, never-before-posted catalog
  // product from suddenly appearing on GoedGeplaatst for the first time
  // (see lib/shopify/placementCutoff.ts). It must NOT also block updating
  // the photos/attributes of an ad that's already live — that reused
  // exactly this code path (force=true resync after the "sold" sticker is
  // applied) and, for every pre-cutoff product, was throwing here and
  // silently leaving the live Marktplaats ad on its stale, pre-sticker
  // photos forever.
  if (params.shopifyProductId !== null && !hasSucceededBefore && !CUTOFF_EXCEPTIONS.has(params.shopifyProductId)) {
    const createdAt = Date.parse(params.preview?.shopifyCreatedAt ?? "");
    if (!Number.isFinite(createdAt)) {
      throw new GoedgeplaatstConfigError("De aanmaaktijd van dit Shopify-product kon niet worden vastgesteld.");
    }
    if (!isNewEnoughForPlacement(params.preview?.shopifyCreatedAt)) {
      throw new GoedgeplaatstConfigError("Dit Shopify-product is aangemaakt vóór 8 december 2026 om 22:25 Nederlandse tijd en mag niet naar GoedGeplaatst.");
    }
  }

  if (hasSucceededBefore && !params.force) {
    return {
      mock: existing.mock,
      reused: true,
      adId: Number(existing.goedgeplaatst_ad_id),
      attributeStatuses: [],
      missingMandatory: [],
      imagesAdded: 0,
      changed: true,
    };
  }

  const { categoryAttributes } = await listAttributesForCategory(params.categoryId);
  const attrDefs = categoryAttributes.attributes.flatMap((a) => a.attributes);

  let mapping: AdMappingResult;
  let imageUrls: string[];

  if (params.preview) {
    mapping = buildAdPayloadFromShopifyPreview({
      preview: params.preview,
      userId: config.userId ?? 0,
      categoryId: params.categoryId,
      categoryAttributes: attrDefs,
      manufacturer: config.manufacturer,
      manualOverrides: params.manualOverrides,
    });
    imageUrls = params.preview.imageUrls;
  } else if (params.manual) {
    mapping = buildManualAdPayload({
      input: params.manual,
      userId: config.userId ?? 0,
      categoryId: params.categoryId,
      categoryAttributes: attrDefs,
      manufacturer: config.manufacturer,
      manualOverrides: params.manualOverrides,
    });
    imageUrls = params.manual.imageUrls;
  } else {
    throw new Error("createConceptAd: geef `preview` (Shopify) of `manual` (testformulier) door.");
  }

  if (mapping.missingMandatory.length > 0) {
    throw new GoedgeplaatstConfigError(
      `Verplichte kenmerken ontbreken voor deze categorie: ${mapping.missingMandatory.join(", ")}. Vul de fabrikantgegevens (GOEDGEPLAATST_MANUFACTURER_*) in of kies een andere categorie.`
    );
  }

  if (!mock && !hasSucceededBefore && params.shopifyProductId && params.preview?.productUrl) {
    mapping.payload.url = await finalizeCopiedProductUrl(
      params.shopifyProductId, params.preview.goedgeplaatstTitle, params.preview.productUrl
    );
  }

  const existingAdIdForUnchangedCheck = params.force && hasSucceededBefore ? Number(existing!.goedgeplaatst_ad_id) : null;
  if (!mock && params.skipIfUnchanged && existingAdIdForUnchangedCheck) {
    const [liveAd] = await goedgeplaatstRequest<GoedgeplaatstAd[]>(
      "GET", `ads/?adId=${existingAdIdForUnchangedCheck}&userId=${config.userId}`
    );
    if (liveAd && adContentUnchanged(liveAd, mapping.payload)) {
      return {
        mock: false,
        reused: true,
        adId: existingAdIdForUnchangedCheck,
        attributeStatuses: mapping.attributeStatuses,
        missingMandatory: [],
        imagesAdded: 0,
        changed: false,
      };
    }
  }

  let adId: number;
  if (mock) {
    adId = params.force && hasSucceededBefore ? Number(existing!.goedgeplaatst_ad_id) : generateMockAdId();
  } else {
    try {
      // "Opnieuw posten" (force=true) on a link that already has an adId:
      // POST /ads/ with the SAME externalAdId is a no-op on GoedGeplaatst's
      // side (live-confirmed — it silently returns the existing ad
      // unchanged, title/description/attributes included, instead of
      // creating or updating anything). PUT /ads/<adId> is the actual update
      // call; POST stays for the real first-time-creation path.
      const existingAdId = params.force && hasSucceededBefore ? Number(existing!.goedgeplaatst_ad_id) : null;
      const ad = existingAdId
        ? await goedgeplaatstRequest<GoedgeplaatstAd>("PUT", `ads/${existingAdId}`, { ...mapping.payload, adId: existingAdId })
        : await goedgeplaatstRequest<GoedgeplaatstAd>("POST", "ads/", mapping.payload);
      adId = ad.adId ?? existingAdId!;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await upsertLink({
        linkKey: params.linkKey,
        environment: config.environment,
        shopifyProductId: params.shopifyProductId,
        adId: 0,
        conceptStatus: "error",
        mock: false,
        lastError: message,
      });
      await logGoedgeplaatstSync({ linkKey: params.linkKey, shopifyProductId: params.shopifyProductId ?? undefined, action: "create_concept_ad", apiOperation: "POST /ads/", result: "error", message });
      throw err;
    }
  }

  let imagesAdded = 0;
  if (imageUrls.length > 0 && !params.skipImages) {
    if (mock) {
      imagesAdded = imageUrls.length;
    } else {
      // force + an already-existing ad = an explicit re-sync (e.g. the
      // product's Shopify photos were watermarked after the ad was first
      // created) — use the REPLACE variant so the stale pre-watermark
      // images actually get swapped out, not piled on top of. First-time
      // creation still uses the ADD variant: there's nothing to replace yet,
      // and PUT /images/<adId> is the only one of the two documented
      // endpoints guaranteed to work against a brand-new, image-less ad.
      const isResync = Boolean(params.force) && hasSucceededBefore;
      const apiOperation = isResync ? "POST /images/" : `PUT /images/${adId}`;
      try {
        let result: GoedgeplaatstAddImagesResult;
        if (isResync) {
          const body: GoedgeplaatstReplaceImagesInput = { adId, images: imageUrls.map((url, i) => ({ counter: i, image: { url } })) };
          result = await goedgeplaatstRequest<GoedgeplaatstAddImagesResult>("POST", "images/", body);
        } else {
          const body: GoedgeplaatstAddImagesInput = { images: imageUrls.map((url, i) => ({ counter: i, image: { url } })) };
          result = await goedgeplaatstRequest<GoedgeplaatstAddImagesResult>("PUT", `images/${adId}`, body);
        }
        imagesAdded = result.images?.length ?? 0;
      } catch (err) {
        // Images failing to attach must not roll back an already-created
        // concept ad — it exists; we just report fewer images than requested.
        await logGoedgeplaatstSync({
          linkKey: params.linkKey,
          shopifyProductId: params.shopifyProductId ?? undefined,
          goedgeplaatstAdId: adId,
          action: isResync ? "resync_images" : "add_images",
          apiOperation,
          result: "error",
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  await upsertLink({
    linkKey: params.linkKey,
    environment: config.environment,
    shopifyProductId: params.shopifyProductId,
    adId,
    conceptStatus: "concept",
    mock,
    sentAttributes: mapping.attributeStatuses
      .filter((s) => s.value !== null)
      .map((s) => ({ key: s.key, label: s.label, value: s.value as string | number })),
  });
  await logGoedgeplaatstSync({
    linkKey: params.linkKey,
    shopifyProductId: params.shopifyProductId ?? undefined,
    goedgeplaatstAdId: adId,
    action: "create_concept_ad",
    apiOperation: mock ? "mock" : "POST /ads/",
    result: mock ? "mock" : "ok",
  });

  return { mock, reused: false, adId, attributeStatuses: mapping.attributeStatuses, missingMandatory: mapping.missingMandatory, imagesAdded, changed: true };
}

export interface VerifyAdResult {
  mock: boolean;
  found: boolean;
  ad: GoedgeplaatstAd | null;
  status: GoedgeplaatstStatus | null;
  /**
   * STAP 7: explicit distinction — never conflate "saved" with "published".
   * We never call publish, so onMarktplaats is always false in this version,
   * but it is still computed from the real GET /status/ response shape so
   * the field is meaningful the moment a future (out-of-scope) publish step
   * might exist.
   */
  savedInEnvironment: "sandbox" | "production";
  visibleInCustomerPortal: boolean;
  onMarktplaats: boolean;
  message: string;
  /**
   * STAP 7/8: explicit comparison of what we SENT in POST /ads/ (persisted
   * at creation time, see upsertLink's sentAttributes) against what GET
   * /ads/ actually reports back now. null when nothing was persisted for
   * this link (e.g. an ad created before this comparison existed, or a mock
   * ad) — never fabricated as "confirmed" in that case.
   */
  attributeDiff: AttributeDiffResult | null;
}

export interface AttributeDiffResult {
  confirmed: { key: string; label: string; value: string | number }[];
  missing: { key: string; label: string; sentValue: string | number }[];
  mismatched: { key: string; label: string; sentValue: string | number; returnedValue: string | number }[];
}

function diffSentVsReturnedAttributes(
  sent: { key: string; label: string; value: string | number }[],
  ad: GoedgeplaatstAd
): AttributeDiffResult {
  const returnedMap = new Map<string, string | number>();
  for (const group of ad.attributes ?? []) {
    for (const v of group.values ?? []) {
      returnedMap.set(v.key, v.value);
    }
  }

  const confirmed: AttributeDiffResult["confirmed"] = [];
  const missing: AttributeDiffResult["missing"] = [];
  const mismatched: AttributeDiffResult["mismatched"] = [];

  for (const s of sent) {
    if (!returnedMap.has(s.key)) {
      missing.push({ key: s.key, label: s.label, sentValue: s.value });
      continue;
    }
    const returnedValue = returnedMap.get(s.key)!;
    // Loose string compare — GoedGeplaatst may echo a number as a string or vice versa.
    if (String(returnedValue) === String(s.value)) {
      confirmed.push({ key: s.key, label: s.label, value: s.value });
    } else {
      mismatched.push({ key: s.key, label: s.label, sentValue: s.value, returnedValue });
    }
  }

  return { confirmed, missing, mismatched };
}

/**
 * Verifies a previously created concept ad via GET /ads/ (never trusts the
 * create response alone — STAP 7 requires a fresh GET to prove it actually
 * landed) plus GET /status/<userId>/<adId> for the publish-state fields.
 */
export async function verifyAd(linkKey: string): Promise<VerifyAdResult> {
  const config = getGoedgeplaatstConfig();
  const rows = await query<{ goedgeplaatst_ad_id: string | null; mock: boolean; sent_attributes: { key: string; label: string; value: string | number }[] | null }>(
    "SELECT goedgeplaatst_ad_id, mock, sent_attributes FROM goedgeplaatst_product_link WHERE link_key = $1 AND environment = $2",
    [linkKey, config.environment]
  );
  const row = rows[0];
  if (!row?.goedgeplaatst_ad_id) {
    return {
      mock: isGoedgeplaatstMockMode(),
      found: false,
      ad: null,
      status: null,
      savedInEnvironment: config.environment,
      visibleInCustomerPortal: false,
      onMarktplaats: false,
      message: "Geen GoedGeplaatst-advertentie gevonden voor deze koppeling — maak er eerst een aan.",
      attributeDiff: null,
    };
  }
  // pg returns a JSONB column already parsed; a plain-text fallback (should
  // not happen for this column, but cheap to guard) is parsed defensively.
  const sentAttributes: { key: string; label: string; value: string | number }[] =
    Array.isArray(row.sent_attributes)
      ? row.sent_attributes
      : typeof row.sent_attributes === "string"
      ? (() => {
          try {
            return JSON.parse(row.sent_attributes as unknown as string);
          } catch {
            return [];
          }
        })()
      : [];

  const adId = Number(row.goedgeplaatst_ad_id);

  if (row.mock) {
    const ad = buildMockAd({ adId, title: "(mock)", description: "(mock)", categoryId: 0, imageUrls: [] });
    return {
      mock: true,
      found: true,
      ad,
      status: buildMockStatus(adId, config.userId ?? 0),
      savedInEnvironment: config.environment,
      visibleInCustomerPortal: false,
      onMarktplaats: false,
      message: "GESIMULEERD (mock) resultaat — geen echte GoedGeplaatst-aanroep.",
      attributeDiff: null,
    };
  }

  try {
    // userId is required here (confirmed live: without it GET /ads/ errors
    // with "missing field: userId") — same requirement as the listConceptAds
    // query below, just not previously applied to this single-ad lookup.
    const ads = await goedgeplaatstRequest<GoedgeplaatstAd[]>("GET", `ads/?adId=${adId}&userId=${config.userId}`);
    const ad = ads.find((a) => a.adId === adId) ?? null;
    if (!ad) {
      return {
        mock: false,
        found: false,
        ad: null,
        status: null,
        savedInEnvironment: config.environment,
        visibleInCustomerPortal: false,
        onMarktplaats: false,
        message: `GET /ads/ gaf de advertentie (adId ${adId}) niet terug — nog niet (zeker) opgeslagen in GoedGeplaatst.`,
        attributeDiff: null,
      };
    }

    let status: GoedgeplaatstStatus | null = null;
    try {
      status = await goedgeplaatstRequest<GoedgeplaatstStatus>("GET", `status/${config.userId}/${adId}`);
    } catch {
      // Status endpoint failing does not invalidate the GET /ads/ confirmation above.
    }

    const onlineOnAnyPortal = Boolean(status?.portals?.some((p) => p.publish?.online));
    await logGoedgeplaatstSync({ linkKey, goedgeplaatstAdId: adId, action: "verify_ad", apiOperation: "GET /ads/", result: "ok" });

    const attributeDiff = sentAttributes.length > 0 ? diffSentVsReturnedAttributes(sentAttributes, ad) : null;

    return {
      mock: false,
      found: true,
      ad,
      status,
      savedInEnvironment: config.environment,
      // A sandbox ad does not need to be visible in the regular customer
      // portal (per STAP 7); we only report "visible" when we are in
      // production AND the ad actually came back.
      visibleInCustomerPortal: config.environment === "production",
      onMarktplaats: onlineOnAnyPortal, // always false in this version — we never publish.
      message:
        ad.status === "concept"
          ? `Advertentie succesvol opgeslagen in GoedGeplaatst als concept (${config.environment}).`
          : `Advertentie gevonden, maar status is "${ad.status}" (verwacht: concept).`,
      attributeDiff,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logGoedgeplaatstSync({ linkKey, goedgeplaatstAdId: adId, action: "verify_ad", apiOperation: "GET /ads/", result: "error", message });
    return {
      mock: false,
      found: false,
      ad: null,
      status: null,
      savedInEnvironment: config.environment,
      visibleInCustomerPortal: false,
      onMarktplaats: false,
      message,
      attributeDiff: null,
    };
  }
}

export interface ListConceptsResult {
  mock: boolean;
  ads: GoedgeplaatstAd[];
}

export async function listConceptAds(): Promise<ListConceptsResult> {
  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode()) {
    return { mock: true, ads: [] };
  }
  const query_ = config.userId ? `ads/?userId=${config.userId}&status=concept` : "ads/?status=concept";
  const ads = await goedgeplaatstRequest<GoedgeplaatstAd[]>("GET", query_);
  return { mock: false, ads };
}

export async function getLinkForShopifyProduct(shopifyProductId: string) {
  const config = getGoedgeplaatstConfig();
  const rows = await query<{ link_key: string; goedgeplaatst_ad_id: string | null; concept_status: string; mock: boolean; last_sync_at: string | null; last_error: string | null }>(
    "SELECT link_key, goedgeplaatst_ad_id, concept_status, mock, last_sync_at, last_error FROM goedgeplaatst_product_link WHERE shopify_product_id = $1 AND environment = $2",
    [shopifyProductId, config.environment]
  );
  return rows[0] ?? null;
}

export interface PublishAdResult {
  mock: boolean;
  adId: number;
  portal: "marktplaats";
  message: string;
}

/**
 * Actually publishes a concept ad to Marktplaats — POST /publish/. This is
 * the ONE call site in the entire codebase allowed to reach a /publish/
 * endpoint, and even this one is blocked unless GOEDGEPLAATST_ALLOW_PUBLISH
 * is explicitly true (see config.ts's assertEndpointAllowed — the real
 * guard; this function does not duplicate that check, it relies on it).
 * Puts a real, public advertisement on marktplaats.nl and can incur real
 * costs on the account. Only ever call this after the account holder has
 * explicitly, separately confirmed this specific action for this specific
 * ad — never as a side effect of creating/updating a concept.
 */
export async function publishAdToMarktplaats(adId: number): Promise<PublishAdResult> {
  const config = getGoedgeplaatstConfig();
  if (isGoedgeplaatstMockMode()) {
    await logGoedgeplaatstSync({ goedgeplaatstAdId: adId, action: "publish_ad", apiOperation: "POST /publish/ (mock)", result: "mock" });
    return { mock: true, adId, portal: "marktplaats", message: "GESIMULEERD — geen echte publicatie (mock mode, geen API-sleutel)." };
  }
  if (!config.userId) {
    throw new GoedgeplaatstConfigError("Geen GOEDGEPLAATST_USER_ID geconfigureerd — kan niet publiceren.");
  }
  try {
    await goedgeplaatstRequest<unknown>("POST", "publish/", { userId: config.userId, adId, portal: "marktplaats" });
    await logGoedgeplaatstSync({ goedgeplaatstAdId: adId, action: "publish_ad", apiOperation: "POST /publish/", result: "ok" });
    return { mock: false, adId, portal: "marktplaats", message: "Publicatieverzoek verzonden naar Marktplaats." };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logGoedgeplaatstSync({ goedgeplaatstAdId: adId, action: "publish_ad", apiOperation: "POST /publish/", result: "error", message });
    throw err;
  }
}

export { MOCK_USER };

/** Change the cover of an already online ad through the portal update endpoint. */
export async function syncOnlineMarktplaatsCover(productId: string, coverUrl: string): Promise<void> {
  const { userId } = getGoedgeplaatstConfig();
  const link = await getLinkForShopifyProduct(productId);
  const adId = Number(link?.goedgeplaatst_ad_id);
  if (!userId || !adId || link?.mock) return;

  const response = await goedgeplaatstRequest<GoedgeplaatstStatus | GoedgeplaatstStatus[]>(
    "GET", `status/${userId}/${adId}`
  );
  const status = (Array.isArray(response) ? response : [response]).find((row) => row.adId === adId);
  if (!status) throw new Error("GoedGeplaatst bevestigde de advertentiestatus niet.");
  const portal = status.portals?.find((row) => row.portal === "marktplaats")?.publish;
  if (!portal?.online) {
    if (portal?.pending || portal?.processing) throw new Error("Marktplaats verwerkt deze advertentie nog.");
    return;
  }

  type AdWithImageSources = Omit<GoedgeplaatstAd, "images"> & {
    images: { counter: number; image: { s3: string } }[];
  };
  const ads = await goedgeplaatstRequest<AdWithImageSources[]>(
    "GET", `ads/?adId=${adId}&userId=${userId}&useCache=0`
  );
  const ad = ads.find((row) => row.adId === adId && String(row.externalAdId) === productId);
  if (!ad?.images?.length || !coverUrl) throw new Error("Hoofdfoto of gekoppelde advertentie ontbreekt.");

  const remaining = [...ad.images].sort((a, b) => a.counter - b.counter).slice(1);
  const urls = [coverUrl, ...remaining.map((row) => row.image?.s3)];
  if (urls.some((url) => !url)) throw new Error("Een bestaande advertentiefoto kan niet worden behouden.");

  const body: GoedgeplaatstReplaceImagesInput = {
    adId,
    images: urls.map((url, counter) => ({ counter, image: { url } })),
  };
  const replaced = await goedgeplaatstRequest<GoedgeplaatstAddImagesResult>("POST", "images/", body);
  if (replaced.images?.length !== urls.length) throw new Error("GoedGeplaatst bevestigde niet alle foto's.");
  await goedgeplaatstRequest("PUT", "publish/", { userId, adId, portal: "marktplaats" });
}
