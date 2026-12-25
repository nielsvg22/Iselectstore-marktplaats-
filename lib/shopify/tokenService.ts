// Keeps a Shopify Admin API access token alive indefinitely. Client
// Credentials Grant tokens expire after ~24h — this service transparently
// refreshes one before it expires and persists it in Postgres so every
// serverless function instance (and every redeploy) shares the same live
// token, without ever needing a human to paste a new one into Vercel again.
import { query } from "../db";

interface TokenRow {
  access_token: string;
  expires_at: string;
}

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

// Per-lambda-instance cache — avoids a DB round trip on every request while
// the token is still comfortably valid; Postgres is the source of truth
// across instances and cold starts.
let memCache: CachedToken | null = null;

const REFRESH_BUFFER_MS = 5 * 60 * 1000; // refresh 5 minutes before actual expiry

async function requestNewToken(): Promise<CachedToken> {
  const domain = process.env.SHOPIFY_STORE_DOMAIN;
  const clientId = process.env.SHOPIFY_CLIENT_ID || process.env.SHOPIFY_APP_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  if (!domain || !clientId || !clientSecret) {
    throw new Error("SHOPIFY_STORE_DOMAIN / SHOPIFY_CLIENT_ID / SHOPIFY_CLIENT_SECRET not configured — cannot refresh Shopify token");
  }

  const res = await fetch(`https://${domain}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!res.ok) {
    throw new Error(`Shopify token refresh failed (${res.status})`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  if (!data.access_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
    throw new Error("Invalid Shopify token response");
  }
  const expiresAtMs = Date.now() + data.expires_in * 1000;

  await query(
    `INSERT INTO shopify_admin_token (id, access_token, expires_at, updated_at)
     VALUES (1, $1, $2, now())
     ON CONFLICT (id) DO UPDATE SET access_token = $1, expires_at = $2, updated_at = now()`,
    [data.access_token, new Date(expiresAtMs).toISOString()]
  );

  return { token: data.access_token, expiresAtMs };
}

// Share refreshes across concurrent webhook deliveries in this process.
let inFlight: Promise<string> | undefined;
export async function getShopifyAccessToken(rejected?: string): Promise<string> {
  if (memCache && memCache.token !== rejected && memCache.expiresAtMs - REFRESH_BUFFER_MS > Date.now()) {
    return memCache.token;
  }
  if (inFlight) {
    const current = await inFlight;
    if (current !== rejected) return current;
    // A concurrent normal lookup may have read the rejected DB token.
    if (inFlight) return inFlight;
  }
  memCache = null;
  inFlight = loadToken(rejected).finally(() => { inFlight = undefined; });
  return inFlight;
}

async function loadToken(rejected?: string): Promise<string> {
  const rows = await query<TokenRow>("SELECT access_token, expires_at FROM shopify_admin_token WHERE id = 1");
  if (rows[0] && rows[0].access_token !== rejected) {
    const expiresAtMs = new Date(rows[0].expires_at).getTime();
    if (expiresAtMs - REFRESH_BUFFER_MS > Date.now()) {
      memCache = { token: rows[0].access_token, expiresAtMs };
      return rows[0].access_token;
    }
  }

  const fresh = await requestNewToken();
  memCache = fresh;
  return fresh.token;
}
