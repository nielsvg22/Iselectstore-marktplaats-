/**
 * iSelectPay TEST-omgeving — eigen, volledig losstaande Shopify Admin API-client.
 *
 * Deliberately NOT reusing lib/shopify/client.ts or lib/shopify/tokenService.ts:
 * die zijn verbonden aan de PRODUCTIE-winkel (SHOPIFY_STORE_DOMAIN env var) en
 * cachen hun token in de productie-Postgres-tabel shopify_admin_token. Een
 * gedeeld codepad is precies het soort fout dat per ongeluk een productiecall
 * zou kunnen laten lekken. Deze module leest UITSLUITEND ISELECTPAY_TEST_*-
 * env-variabelen en valideert het store-domein bij elke aanroep (zie guard.ts).
 */
import { assertAllowedStoreDomain, assertTestModeEnabled } from "./guard";

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

let memCache: CachedToken | null = null;
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

function config() {
  assertTestModeEnabled();
  const domain = process.env.ISELECTPAY_TEST_SHOPIFY_STORE_DOMAIN;
  const clientId = process.env.ISELECTPAY_TEST_SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.ISELECTPAY_TEST_SHOPIFY_CLIENT_SECRET;
  const version = process.env.ISELECTPAY_TEST_SHOPIFY_API_VERSION || "2024-10";
  if (!domain || !clientId || !clientSecret) {
    throw new Error(
      "iSelectPay: ISELECTPAY_TEST_SHOPIFY_STORE_DOMAIN / _CLIENT_ID / _CLIENT_SECRET ontbreken. Zie .env.local."
    );
  }
  assertAllowedStoreDomain(domain);
  return { domain, clientId, clientSecret, version };
}

async function requestNewToken(): Promise<CachedToken> {
  const { domain, clientId, clientSecret } = config();
  const res = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`iSelectPay: token-aanvraag mislukt (${res.status}): ${body}`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  return { token: data.access_token, expiresAtMs: Date.now() + data.expires_in * 1000 };
}

async function getAccessToken(): Promise<string> {
  if (memCache && memCache.expiresAtMs - REFRESH_BUFFER_MS > Date.now()) {
    return memCache.token;
  }
  memCache = await requestNewToken();
  return memCache.token;
}

async function shopifyFetch(path: string, init?: RequestInit): Promise<unknown> {
  const { domain, version } = config();
  const token = await getAccessToken();
  const res = await fetch(`https://${domain}/admin/api/${version}${path}`, {
    ...init,
    headers: {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`iSelectPay: Shopify API ${res.status} op ${path}: ${body}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

async function shopifyGraphQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const data = (await shopifyFetch(`/graphql.json`, {
    method: "POST",
    body: JSON.stringify({ query, variables }),
  })) as { data?: T; errors?: { message: string }[] };
  if (data.errors?.length) {
    throw new Error(`iSelectPay: Shopify GraphQL-fout: ${data.errors.map((e) => e.message).join("; ")}`);
  }
  return data.data as T;
}

/** Confirms the live shop.myshopify_domain matches the allowlist — the SECOND, independent guard check (not just the configured env var). */
export async function verifyConnectedToTestStoreOnly(): Promise<{ domain: string; name: string; plan: string }> {
  const data = (await shopifyFetch(`/shop.json`)) as {
    shop: { myshopify_domain: string; name: string; plan_name: string };
  };
  assertAllowedStoreDomain(data.shop.myshopify_domain);
  return { domain: data.shop.myshopify_domain, name: data.shop.name, plan: data.shop.plan_name };
}

export interface IselectPayOrder {
  id: string;
  legacyResourceId: string;
  name: string;
  displayFinancialStatus: string;
  totalPriceSet: { shopMoney: { amount: string; currencyCode: string } };
  customer: { id: string; displayName: string; email: string | null } | null;
  paymentGatewayNames: string[];
}

export async function getOrder(orderGid: string): Promise<IselectPayOrder> {
  const { order } = await shopifyGraphQL<{ order: IselectPayOrder }>(
    `query GetOrder($id: ID!) {
      order(id: $id) {
        id legacyResourceId name displayFinancialStatus
        totalPriceSet { shopMoney { amount currencyCode } }
        customer { id displayName email }
        paymentGatewayNames
      }
    }`,
    { id: orderGid }
  );
  if (!order) throw new Error(`iSelectPay: order ${orderGid} niet gevonden op de testwinkel.`);
  return order;
}

/**
 * Markeert een order als betaald via een HANDMATIGE betaling — exact het
 * officiële, door Shopify gedocumenteerde mechanisme voor handmatige
 * betaalmethoden. Schema geverifieerd via live introspectie tegen de
 * testwinkel (2024-10): orderCreateManualPayment(id: ID!, amount: MoneyInput,
 * paymentMethodName: String, processedAt: DateTime) -> { order, userErrors }.
 * Idempotent op aanroepersniveau: paymentService.ts checkt de eigen DB-rij
 * vóór elke aanroep, zodat een herhaalde webhook nooit twee keer markeert.
 */
export async function createManualPayment(
  orderGid: string,
  amount: string,
  currencyCode: string,
  processedAt: string
): Promise<{ orderId: string; financialStatus: string }> {
  assertTestModeEnabled();
  const result = await shopifyGraphQL<{
    orderCreateManualPayment: { order: { id: string; displayFinancialStatus: string } | null; userErrors: { message: string; field: string[] | null }[] };
  }>(
    `mutation CreateManualPayment($id: ID!, $amount: MoneyInput, $paymentMethodName: String, $processedAt: DateTime) {
      orderCreateManualPayment(id: $id, amount: $amount, paymentMethodName: $paymentMethodName, processedAt: $processedAt) {
        order { id displayFinancialStatus }
        userErrors { field message }
      }
    }`,
    { id: orderGid, amount: { amount, currencyCode }, paymentMethodName: "iSelectPay (bankoverschrijving)", processedAt }
  );
  if (result.orderCreateManualPayment.userErrors.length) {
    throw new Error(
      `iSelectPay: orderCreateManualPayment-fout: ${result.orderCreateManualPayment.userErrors.map((e) => e.message).join("; ")}`
    );
  }
  if (!result.orderCreateManualPayment.order) {
    throw new Error("iSelectPay: orderCreateManualPayment gaf geen order terug.");
  }
  return { orderId: result.orderCreateManualPayment.order.id, financialStatus: result.orderCreateManualPayment.order.displayFinancialStatus };
}
