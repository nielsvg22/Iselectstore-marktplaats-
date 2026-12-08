import { getWoocommerceConfig } from "./config";

export interface WoocommerceImage {
  id: number;
  src: string;
}

export interface WoocommerceProduct {
  id: number;
  name: string;
  status: string; // "publish" | "draft" | "pending" | "private"
  description: string;
  short_description: string;
  /** Only ever used as the one-time Shopify variant price at CREATION — this sync never updates price afterward, see sync.ts's module comment. */
  price: string;
  stock_status: string; // "instock" | "outofstock" | "onbackorder"
  stock_quantity: number | null;
  manage_stock: boolean;
  images: WoocommerceImage[];
  date_created_gmt: string;
  date_modified_gmt: string;
}

/** Only the fields this sync actually reads — WooCommerce's real product object has far more. */
async function wcFetch(path: string): Promise<unknown> {
  const config = getWoocommerceConfig();
  if (!config) {
    throw new Error("WooCommerce niet geconfigureerd — WOOCOMMERCE_CONSUMER_KEY/SECRET ontbreken.");
  }
  const auth = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString("base64");
  const res = await fetch(`${config.siteUrl}/wp-json/wc/v3${path}`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`WooCommerce API-fout (${res.status}): ${body.slice(0, 500)}`);
  }
  return res.json();
}

/**
 * Pages through every product in the WooCommerce catalog (any status —
 * callers decide what "sold"/out-of-stock means, see sync.ts). 100/page is
 * WooCommerce's own practical max before responses get slow; 321 products
 * (current catalog size, 2026-12-08) is ~4 pages.
 */
export async function fetchAllWoocommerceProducts(): Promise<WoocommerceProduct[]> {
  const perPage = 100;
  const all: WoocommerceProduct[] = [];
  for (let page = 1; ; page++) {
    const batch = (await wcFetch(`/products?per_page=${perPage}&page=${page}&status=any`)) as WoocommerceProduct[];
    all.push(...batch);
    if (batch.length < perPage) break;
  }
  return all;
}
