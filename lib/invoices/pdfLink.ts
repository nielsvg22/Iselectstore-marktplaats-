import { createHmac, timingSafeEqual } from "node:crypto";

function signature(secret: string, shop: string, order: string, expires: number): Buffer {
  return createHmac("sha256", secret).update(JSON.stringify(["invoice-pdf", shop, order, expires])).digest();
}

export function invoicePdfPath(shop: string, order: string, secret: string): string {
  const expiry = Math.floor(Date.now() / 1000) + 600;
  const params = new URLSearchParams({ id: order, expiry: String(expiry), signature: signature(secret, shop, order, expiry).toString("base64url") });
  return `/api/shopify/invoice/pdf?${params}`;
}

/** Same signature scheme as invoicePdfPath — a link authorizes viewing this
 * order's invoice assets in general, whether as the full PDF or this preview. */
export function invoicePreviewPath(shop: string, order: string, secret: string): string {
  const expiry = Math.floor(Date.now() / 1000) + 600;
  const params = new URLSearchParams({ id: order, expiry: String(expiry), signature: signature(secret, shop, order, expiry).toString("base64url") });
  return `/api/shopify/invoice/preview?${params}`;
}

export function isValidInvoicePdfLink(shop: string, order: string, expiry: string, token: string, secret: string): boolean {
  const expires = Number(expiry);
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(order) || !Number.isSafeInteger(expires) ||
      expires <= Math.floor(Date.now() / 1000) || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return false;
  const expected = signature(secret, shop, order, expires);
  const supplied = Buffer.from(token, "base64url");
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}
