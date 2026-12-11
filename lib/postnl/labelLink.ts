import { createHmac, timingSafeEqual } from "node:crypto";

function signature(secret: string, shop: string, order: string, expires: number): Buffer {
  return createHmac("sha256", secret).update(JSON.stringify(["postnl-label", shop, order, expires])).digest();
}

export function postnlLabelPath(shop: string, order: string, secret: string): string {
  const expiry = Math.floor(Date.now() / 1000) + 600;
  const params = new URLSearchParams({ id: order, expiry: String(expiry), signature: signature(secret, shop, order, expiry).toString("base64url") });
  return `/api/shopify/postnl/label?${params}`;
}

/** Same signature scheme as postnlLabelPath — a link authorizes viewing this
 * order's PostNL label assets in general, whether the full PDF or this preview. */
export function postnlLabelPreviewPath(shop: string, order: string, secret: string): string {
  const expiry = Math.floor(Date.now() / 1000) + 600;
  const params = new URLSearchParams({ id: order, expiry: String(expiry), signature: signature(secret, shop, order, expiry).toString("base64url") });
  return `/api/shopify/postnl/preview?${params}`;
}

export function isValidPostnlLabelLink(shop: string, order: string, expiry: string, token: string, secret: string): boolean {
  const expires = Number(expiry);
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(order) || !Number.isSafeInteger(expires) ||
      expires <= Math.floor(Date.now() / 1000) || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return false;
  const expected = signature(secret, shop, order, expires);
  const supplied = Buffer.from(token, "base64url");
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}

function sandboxTestSignature(secret: string, shop: string, testId: string, expires: number): Buffer {
  return createHmac("sha256", secret).update(JSON.stringify(["postnl-sandbox-test", shop, testId, expires])).digest();
}

export function postnlSandboxTestLabelPath(shop: string, testId: number, secret: string, kind: "label" | "preview"): string {
  const expiry = Math.floor(Date.now() / 1000) + 600;
  const id = String(testId);
  const params = new URLSearchParams({ id, expiry: String(expiry), signature: sandboxTestSignature(secret, shop, id, expiry).toString("base64url") });
  return `/api/shopify/postnl/sandbox-test/${kind}?${params}`;
}

export function isValidSandboxTestLabelLink(shop: string, testId: string, expiry: string, token: string, secret: string): boolean {
  const expires = Number(expiry);
  if (!/^\d+$/.test(testId) || !Number.isSafeInteger(expires) ||
      expires <= Math.floor(Date.now() / 1000) || !/^[a-zA-Z0-9_-]{43}$/.test(token)) return false;
  const expected = sandboxTestSignature(secret, shop, testId, expires);
  const supplied = Buffer.from(token, "base64url");
  return supplied.length === expected.length && timingSafeEqual(expected, supplied);
}
