import { NextRequest, NextResponse } from "next/server";
import { createSubscription } from "@/services/inventory/subscriptionService";
import { getProduct } from "@/lib/shopify/client";
import { resolveProductIdentity } from "@/services/shopify/productIdentity";
import { consumeRateLimit } from "@/lib/rateLimit";
import { createEmailProvider } from "@/services/notifications/emailProviderFactory";

// iSelectStore huisstijl (zie docs/notifications/brand.css en assets/theme.css
// in het theme-repo): navy #1f3049, koraal #f9858b/koraal-ink #ef6570,
// lichtblauw/lichtroze kaartachtergronden, Poppins met Arial/Helvetica-fallback.
// Logo eenmalig geüpload naar Shopify Files (zie app/api/shopify/upload-image) —
// een permanente cdn.shopify.com-URL, geen lokaal bestand (mailclients kunnen
// geen relatieve/lokale paden laden).
const BRAND = {
  navy: "#1f3049",
  coral: "#f9858b",
  coralInk: "#ef6570",
  lightpink: "#ffe6ed",
  lightblue: "#e4ecf4",
  muted: "#6b7280",
  anthracite: "#25292d",
  line: "#e4ecf4",
  logoUrl: "https://cdn.shopify.com/s/files/1/1101/0365/8887/files/iselectstore-email-logo.png?v=1796059153",
};

function escapeHtml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Shared branded email shell for the inventory-notification mails — same
 * logo/colors/type as the live storefront and the Shopify notification
 * templates (docs/notifications/ in the theme repo), so these read as one
 * system rather than a generic transactional email. */
function brandedEmailHtml(params: {
  eyebrow: string;
  heading: string;
  intro: string | null;
  rows: [string, string][];
  cta: { label: string; href: string };
}): string {
  const rowsHtml = params.rows
    .map(
      ([label, value], i) => `
                  <p style="margin:0 0 6px;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:${BRAND.muted};">${escapeHtml(label)}</p>
                  <p style="margin:0 0 ${i === params.rows.length - 1 ? 0 : 16}px;font-size:15px;font-weight:600;color:${BRAND.navy};">${escapeHtml(value)}</p>`
    )
    .join("");

  return `
  <div style="background:${BRAND.lightblue};padding:40px 16px;font-family:'Poppins',Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${BRAND.line};">
      <tr>
        <td style="background:#ffffff;padding:28px 32px 20px;text-align:left;border-bottom:1px solid ${BRAND.line};">
          <img src="${BRAND.logoUrl}" alt="iSelectStore" width="160" style="display:block;max-width:160px;height:auto;border:0;" />
        </td>
      </tr>
      <tr>
        <td style="padding:32px;">
          <p style="margin:0 0 8px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${BRAND.coralInk};">${escapeHtml(params.eyebrow)}</p>
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${BRAND.navy};font-weight:700;">${escapeHtml(params.heading)}</h1>
          ${params.intro ? `<p style="margin:0 0 24px;font-size:15px;line-height:1.7;color:${BRAND.anthracite};">${escapeHtml(params.intro)}</p>` : ""}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.lightpink};border-radius:14px;">
            <tr>
              <td style="padding:18px 20px;">${rowsHtml}</td>
            </tr>
          </table>
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:28px;">
            <tr>
              <td style="background:${BRAND.coral};border-radius:28px;">
                <a href="${params.cta.href}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;">${escapeHtml(params.cta.label)}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:20px 32px;border-top:1px solid ${BRAND.line};">
          <p style="margin:0;font-size:12px;color:${BRAND.muted};">iSelectStore &middot; Hezeweg 74, 7335 BR Apeldoorn</p>
        </td>
      </tr>
    </table>
  </div>`;
}

/** Internal notification — tells the shop who just signed up for a stock alert and for what. Best-effort: never blocks or fails the subscription itself. */
async function notifyShopOfNewSubscription(params: { email: string; productType: string; model: string; storage: string }): Promise<void> {
  const notifyTo = process.env.SHOP_NOTIFY_EMAIL || process.env.GOEDGEPLAATST_MANUFACTURER_EMAIL;
  if (!notifyTo) return;

  try {
    const provider = createEmailProvider();
    const modelLabel = [params.model, params.storage].filter(Boolean).join(" ");

    const html = brandedEmailHtml({
      eyebrow: "Nieuwe voorraadmelding-aanmelding",
      heading: modelLabel,
      intro: null,
      rows: [
        ["E-mail", params.email],
        ["Producttype", params.productType],
        ["Model", modelLabel],
      ],
      cta: { label: "Open in Shopify-admin", href: `https://${process.env.SHOPIFY_STORE_DOMAIN || ""}/admin` },
    });

    const text = [
      "iSelectStore — Nieuwe voorraadmelding-aanmelding",
      "",
      `E-mail: ${params.email}`,
      `Producttype: ${params.productType}`,
      `Model: ${modelLabel}`,
    ].join("\n");

    await provider.send({
      to: notifyTo,
      subject: `Nieuwe voorraadmelding-aanmelding: ${modelLabel}`,
      html,
      text,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[inventory-subscribe] notify-shop mail mislukt:", message);
  }
}

/** Confirms the subscription to the customer themselves, same email style as
 * notifyShopOfNewSubscription above. Best-effort: never blocks or fails the
 * subscription itself. */
async function sendCustomerConfirmation(params: { email: string; productType: string; model: string; storage: string }): Promise<void> {
  try {
    const provider = createEmailProvider();
    const modelLabel = [params.model, params.storage].filter(Boolean).join(" ");

    const html = brandedEmailHtml({
      eyebrow: "Je staat op de lijst",
      heading: modelLabel,
      intro: "We laten je via dit e-mailadres weten zodra dit toestel weer op voorraad is.",
      rows: [
        ["Producttype", params.productType],
        ["Model", modelLabel],
      ],
      cta: { label: "Bekijk de webshop", href: "https://iselectstore.nl" },
    });

    const text = [
      "iSelectStore — Je staat op de lijst",
      "",
      `We laten je weten zodra dit toestel weer op voorraad is.`,
      `Producttype: ${params.productType}`,
      `Model: ${modelLabel}`,
    ].join("\n");

    await provider.send({
      to: params.email,
      subject: `Je staat op de lijst: ${modelLabel}`,
      html,
      text,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[inventory-subscribe] customer-confirmation mail mislukt:", message);
  }
}

export const dynamic = "force-dynamic";

/** Rejects oversized bodies before we even try to parse them. */
const MAX_BODY_BYTES = 8 * 1024;

const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_PER_IP = Number(process.env.INVENTORY_SUBSCRIBE_RATE_IP || 20);
const RATE_LIMIT_PER_EMAIL = Number(process.env.INVENTORY_SUBSCRIBE_RATE_EMAIL || 10);

/** Pragmatic RFC-5322 subset: local@domain.tld, no spaces, no consecutive dots. */
function isValidEmail(email: string): boolean {
  if (!email || email.length > 254) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return false;
  if (email.includes("..")) return false;
  const [local, domain] = email.split("@");
  if (!local || !domain || local.length > 64) return false;
  if (local.startsWith(".") || local.endsWith(".")) return false;
  if (!domain.includes(".") || domain.startsWith(".") || domain.endsWith(".")) return false;
  return true;
}

/** Collects the hostnames the storefront may call us from. `www.` is ignored. */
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
  // Live storefront domain (custom domain) — ook bron van de product-URL in de mail.
  add(process.env.SHOPIFY_STOREFRONT_URL);
  add(process.env.SHOPIFY_STORE_DOMAIN);
  for (const extra of (process.env.CORS_ORIGINS || "").split(",")) add(extra);
  return hosts;
}

function isAllowedOrigin(origin: string | null): boolean {
  // No Origin header = same-origin request or server-to-server call.
  if (!origin) return true;

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") return false;

  const host = url.hostname.replace(/^www\./, "");
  // Theme previews and any future shop on the platform all live on *.myshopify.com.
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

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || "unknown";
}

function fail(origin: string | null, status: number, code: string, message: string) {
  return NextResponse.json({ error: message, code }, { status, headers: corsHeaders(origin) });
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");

  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return fail(origin, 413, "error", "Verzoek is te groot.");
  }

  const ip = clientIp(req);
  const ipLimit = consumeRateLimit(`subscribe:ip:${ip}`, RATE_LIMIT_PER_IP, RATE_WINDOW_MS);
  if (!ipLimit.allowed) {
    const headers = { ...corsHeaders(origin), "Retry-After": String(ipLimit.retryAfterSeconds) };
    return NextResponse.json(
      { error: "Te veel aanmeldingen. Probeer het later opnieuw.", code: "rate_limited" },
      { status: 429, headers }
    );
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

  try {
    const email = String(body.email || "").trim().toLowerCase();
    const productId = String(body.productId || "").trim();

    if (!email || !isValidEmail(email)) {
      return fail(origin, 400, "invalid_email", "Voer een geldig e-mailadres in.");
    }

    const emailLimit = consumeRateLimit(`subscribe:email:${email}`, RATE_LIMIT_PER_EMAIL, RATE_WINDOW_MS);
    if (!emailLimit.allowed) {
      const headers = { ...corsHeaders(origin), "Retry-After": String(emailLimit.retryAfterSeconds) };
      return NextResponse.json(
        { error: "Te veel aanmeldingen voor dit e-mailadres. Probeer het later opnieuw.", code: "rate_limited" },
        { status: 429, headers }
      );
    }

    let productType = String(body.productType || "").trim();
    let model = String(body.model || "").trim();
    let storage = String(body.storage || "").trim();

    if (productId) {
      // Storefront sends the product id; the backend resolves the identity with
      // the exact same code path used when notifications are matched, so a
      // subscription can never drift from what the notifier looks up later.
      if (!/^\d+$/.test(productId)) {
        return fail(origin, 400, "invalid_product", "Ongeldig product.");
      }
      let product;
      try {
        product = await getProduct(productId);
      } catch {
        return fail(origin, 400, "invalid_product", "Ongeldig product.");
      }
      if (!product) {
        return fail(origin, 400, "invalid_product", "Ongeldig product.");
      }
      const identity = await resolveProductIdentity(product);
      productType = identity.productType;
      model = identity.model;
      storage = identity.storage;
    }

    if (!productType || !model) {
      return fail(origin, 400, "unrecognized_product", "Dit product kon niet worden herkend. Probeer het later opnieuw.");
    }

    const { created } = await createSubscription({ email, productType, model, storage });

    if (created) {
      // Fire-and-forget: the subscription is already saved, a mail hiccup
      // here must never affect the response the storefront is waiting on.
      notifyShopOfNewSubscription({ email, productType, model, storage }).catch(() => {});
      sendCustomerConfirmation({ email, productType, model, storage }).catch(() => {});
    }

    if (!created) {
      return NextResponse.json(
        {
          ok: true,
          code: "already_subscribed",
          message: "Je staat al op de lijst voor dit model.",
        },
        { headers: corsHeaders(origin) }
      );
    }

    return NextResponse.json(
      { ok: true, code: "ok", message: "Je ontvangt een melding zodra dit product weer beschikbaar is." },
      { headers: corsHeaders(origin) }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[inventory-subscribe]", message);
    return NextResponse.json({ error: "Er ging iets mis. Probeer het later opnieuw.", code: "error" }, { status: 500, headers: corsHeaders(origin) });
  }
}
