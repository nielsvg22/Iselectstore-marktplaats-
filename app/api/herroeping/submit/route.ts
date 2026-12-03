import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { createWithdrawalRequest } from "@/services/withdrawals/withdrawalService";
import { buildWithdrawalCustomerEmail, buildWithdrawalShopNotificationEmail } from "@/services/withdrawals/withdrawalEmail";
import { createEmailProvider } from "@/services/notifications/emailProviderFactory";
import { consumeRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 10 * 1024;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_PER_IP = Number(process.env.WITHDRAWAL_RATE_IP || 10);

function isValidEmail(email: string): boolean {
  if (email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers.Vary = "Origin";
  }
  return headers;
}

function fail(origin: string | null, status: number, code: string, message: string) {
  return NextResponse.json({ error: message, code }, { status, headers: corsHeaders(origin) });
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

/**
 * Publieke, niet-ingelogd-bereikbare herroepingsknop-endpoint (WebwinkelKeur-
 * eis, verplicht vanaf januari 2027): naam, bestelnummer en e-mailadres,
 * geen inlog nodig. Slaat de aanvraag op en stuurt BEIDE kanten een mail —
 * de klant krijgt zijn verplichte ontvangstbevestiging, de winkel een
 * melding om 'm daadwerkelijk af te handelen. Mislukte mail laat de
 * aanvraag nooit als mislukt terugkomen: die is al opgeslagen.
 */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return fail(origin, 413, "too_large", "Aanvraag te groot.");
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = consumeRateLimit(`herroeping:ip:${ip}`, RATE_LIMIT_PER_IP, RATE_WINDOW_MS);
  if (!ipLimit.allowed) {
    const headers = { ...corsHeaders(origin), "Retry-After": String(ipLimit.retryAfterSeconds) };
    return NextResponse.json({ error: "Te veel aanvragen. Probeer het later opnieuw.", code: "rate_limited" }, { status: 429, headers });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail(origin, 400, "error", "Ongeldige aanvraag.");
  }
  if (!body || typeof body !== "object") {
    return fail(origin, 400, "error", "Ongeldige aanvraag.");
  }

  const naam = String(body.naam || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const bestelnummer = String(body.bestelnummer || "").trim();
  const reden = String(body.reden || "").trim();

  if (!naam || !bestelnummer) {
    return fail(origin, 400, "missing_fields", "Vul je naam en bestelnummer in.");
  }
  if (!email || !isValidEmail(email)) {
    return fail(origin, 400, "invalid_email", "Voer een geldig e-mailadres in.");
  }

  try {
    const withdrawal = await createWithdrawalRequest({ naam, email, bestelnummer, reden: reden || undefined });

    // Best-effort: de aanvraag is al opgeslagen, een mislukte mail mag een
    // succesvolle indiening nooit alsnog als fout teruggeven.
    try {
      const logoBytes = fs.readFileSync(path.join(process.cwd(), "lib/pdf/assets/iselectstore-logo-white.png"));
      const provider = createEmailProvider();

      const customerMail = buildWithdrawalCustomerEmail(withdrawal);
      await provider.send({
        to: email,
        subject: customerMail.subject,
        html: customerMail.html,
        text: customerMail.text,
        attachments: [{ filename: "iselectstore-logo.png", content: logoBytes, contentType: "image/png", contentId: "iselectstore-logo" }],
      });

      const notifyTo = process.env.SHOP_NOTIFY_EMAIL || process.env.GOEDGEPLAATST_MANUFACTURER_EMAIL;
      if (notifyTo) {
        const shopMail = buildWithdrawalShopNotificationEmail(withdrawal);
        await provider.send({ to: notifyTo, subject: shopMail.subject, html: shopMail.html, text: shopMail.text });
      }
    } catch (mailErr) {
      console.error("[herroeping-submit] bevestigingsmail mislukt:", mailErr instanceof Error ? mailErr.message : mailErr);
    }

    return NextResponse.json({ ok: true }, { headers: corsHeaders(origin) });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[herroeping-submit]", message);
    return fail(origin, 500, "error", "Er ging iets mis. Probeer het later opnieuw.");
  }
}
