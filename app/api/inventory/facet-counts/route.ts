import { NextRequest, NextResponse } from "next/server";
import { listProducts } from "@/lib/shopify/client";

export const dynamic = "force-dynamic";

/**
 * Levert de ECHTE, realtime aantallen producten per productType (met
 * voorraad > 0, vendor iSelectStore) — als correctie bovenop Shopify's
 * eigen `collection.filters` telling, die op de "Alle voorraad"-collectie
 * aantoonbaar niet overeenkomt met wat er daadwerkelijk wordt getoond
 * (bijv. filter zegt "iPhone 21" terwijl de pagina zelf 14 producten
 * toont — gereproduceerd rechtstreeks in Shopify's eigen, live-gegenereerde
 * Liquid-output, dus geen index-/cache-vertraging die vanzelf overgaat).
 * De theme overschrijft de weergegeven cijfers hiermee na het laden van
 * de pagina (zie snippets/collection-filter-values.liquid).
 */

interface CacheEntry {
  expiresAt: number;
  counts: Record<string, number>;
}

let cache: CacheEntry | null = null;
const TTL_MS = 5 * 60 * 1000;

function allowedHostnames(): Set<string> {
  const hosts = new Set<string>();
  const add = (value?: string) => {
    if (!value) return;
    const raw = value.trim();
    if (!raw) return;
    try {
      const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
      const host = url.hostname.replace(/^www\./, "");
      if (host) hosts.add(host);
    } catch {
      /* ignore unparsable config */
    }
  };
  add(process.env.NEXT_PUBLIC_APP_URL);
  add(process.env.SHOPIFY_STOREFRONT_URL);
  add(process.env.SHOPIFY_STORE_DOMAIN);
  for (const extra of (process.env.CORS_ORIGINS || "").split(",")) add(extra);
  return hosts;
}

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return false;
  const host = url.hostname.replace(/^www\./, "");
  if (/^[a-z0-9-]+\.myshopify\.com$/.test(host)) return true;
  return allowedHostnames().has(host);
}

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers.Vary = "Origin";
  }
  return headers;
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

async function computeCounts(): Promise<Record<string, number>> {
  const products = await listProducts(1000);
  const counts: Record<string, number> = {};
  for (const product of products) {
    if (product.vendor !== "iSelectStore") continue;
    if (product.status && product.status !== "active") continue;
    const hasStock = product.variants.some((v) => v.inventory_quantity > 0);
    if (!hasStock) continue;
    const type = product.product_type?.trim();
    if (!type) continue;
    counts[type] = (counts[type] || 0) + 1;
  }
  return counts;
}

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin");
  try {
    if (!cache || cache.expiresAt < Date.now()) {
      cache = { expiresAt: Date.now() + TTL_MS, counts: await computeCounts() };
    }
    return NextResponse.json({ ok: true, counts: cache.counts }, { headers: corsHeaders(origin) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[inventory-facet-counts]", message);
    return NextResponse.json({ error: "Er ging iets mis.", code: "error" }, { status: 500, headers: corsHeaders(origin) });
  }
}
