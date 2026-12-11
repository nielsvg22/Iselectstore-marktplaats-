import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { handleExtensionOptions } from "@/lib/http/extensionCors";
import { getPostnlSettings, updatePostnlSettings } from "@/lib/postnl/settingsService";

export const dynamic = "force-dynamic";
export const OPTIONS = handleExtensionOptions;

function accessCheck(request: NextRequest) {
  const auth = authenticateExtensionRequest(request);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const headers = { ...auth.headers, "Cache-Control": "private, no-store" };
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop || !auth.claims.sub || new URL(auth.claims.dest).host !== shop) {
    return { ok: false as const, response: NextResponse.json({ error: "Geen toegang tot deze winkel." }, { status: 403, headers }) };
  }
  return { ok: true as const, headers };
}

/**
 * Lets the PostNL order action switch the shop-wide sandbox/production mode
 * directly from Shopify, per Twan's explicit request — this is a GLOBAL
 * setting (affects every order, not just the one the extension happens to
 * be open on), so it deliberately exposes nothing more than the mode
 * itself and whether each key/right is actually configured; it never
 * accepts or echoes an API key.
 */
export async function GET(request: NextRequest) {
  const access = accessCheck(request);
  if (!access.ok) return access.response;
  const settings = await getPostnlSettings();
  return NextResponse.json({
    testMode: settings.testMode,
    sandboxKeyConfigured: Boolean(process.env.POSTNL_SANDBOX_API_KEY),
    productionKeyConfigured: Boolean(process.env.POSTNL_API_KEY),
    productionRightsConfirmed: process.env.POSTNL_PRODUCTION_RIGHTS_CONFIRMED === "true",
  }, { headers: access.headers });
}

export async function POST(request: NextRequest) {
  const access = accessCheck(request);
  if (!access.ok) return access.response;

  let body: { testMode?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige request body." }, { status: 400, headers: access.headers });
  }
  if (typeof body.testMode !== "boolean") {
    return NextResponse.json({ error: "testMode ontbreekt of is ongeldig." }, { status: 400, headers: access.headers });
  }

  if (!body.testMode) {
    if (!process.env.POSTNL_API_KEY) {
      return NextResponse.json({ error: "Productiemodus kan niet worden geactiveerd: POSTNL_API_KEY is niet geconfigureerd." }, { status: 409, headers: access.headers });
    }
    if (process.env.POSTNL_PRODUCTION_RIGHTS_CONFIRMED !== "true") {
      return NextResponse.json({ error: "Productiemodus is nog niet vrijgegeven (POSTNL_PRODUCTION_RIGHTS_CONFIRMED staat niet aan)." }, { status: 409, headers: access.headers });
    }
  }

  const settings = await updatePostnlSettings({ testMode: body.testMode });
  return NextResponse.json({
    testMode: settings.testMode,
    sandboxKeyConfigured: Boolean(process.env.POSTNL_SANDBOX_API_KEY),
    productionKeyConfigured: Boolean(process.env.POSTNL_API_KEY),
    productionRightsConfirmed: process.env.POSTNL_PRODUCTION_RIGHTS_CONFIRMED === "true",
  }, { headers: access.headers });
}
