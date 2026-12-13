import { createHmac, timingSafeEqual } from "node:crypto";

export const printSessionCookie = "mobile_print_session";

export function createPrintToken(purpose: "link" | "session", expires: number): string | null {
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET || process.env.ADMIN_PANEL_PASSWORD;
  if (!secret) return null;
  const signature = createHmac("sha256", secret).update(`mobile-print:${purpose}:${expires}`).digest("hex");
  return `${expires}.${signature}`;
}

export function validPrintToken(token: string | undefined, purpose: "link" | "session"): boolean {
  if (!token || !/^\d{10}\.[0-9a-f]{64}$/.test(token)) return false;
  const expires = Number(token.split(".")[0]);
  if (expires <= Math.floor(Date.now() / 1000)) return false;
  const expected = createPrintToken(purpose, expires);
  return !!expected && timingSafeEqual(Buffer.from(expected), Buffer.from(token));
}
