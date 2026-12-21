import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { handleExtensionOptions } from "@/lib/http/extensionCors";
import { getShipmentStatus, createShipmentForOrder, recheckShipmentRegistration } from "@/lib/postnl/shipment";
import { postnlLabelPath, postnlLabelPreviewPath } from "@/lib/postnl/labelLink";
import { getOrderForShipment } from "@/lib/shopify/client";
import { getPostnlSettings } from "@/lib/postnl/settingsService";
import { decideInsurance, decidePostnlShipmentPlan } from "@/lib/postnl/insurance";

export const dynamic = "force-dynamic";
export const OPTIONS = handleExtensionOptions;

function checkAccess(request: NextRequest) {
  const auth = authenticateExtensionRequest(request);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const headers = { ...auth.headers, "Cache-Control": "private, no-store" };
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const orderId = request.nextUrl.searchParams.get("id") || "";
  if (!shop || !auth.claims.sub || new URL(auth.claims.dest).host !== shop) {
    return { ok: false as const, response: NextResponse.json({ error: "Geen toegang tot deze winkel." }, { status: 403, headers }) };
  }
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) {
    return { ok: false as const, response: NextResponse.json({ error: "Ongeldige bestelling." }, { status: 400, headers }) };
  }
  return { ok: true as const, shop, orderId, headers };
}

function withLabelPath(shop: string, orderId: string, status: Awaited<ReturnType<typeof getShipmentStatus>>) {
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  // A label is never released for shipping while independent verification
  // (PostNL's separate Shipping Status API) flags a mismatch or a missing
  // registration — the PDF/preview path is withheld entirely, not just
  // hidden behind a warning the user could click past.
  const hasLabel = status && (status.status === "confirmed" || status.status === "preview") && !status.verificationBlocked;
  return status ? {
    ...status,
    label_path: hasLabel && secret ? postnlLabelPath(shop, orderId, secret) : null,
    preview_path: hasLabel && secret ? postnlLabelPreviewPath(shop, orderId, secret) : null,
  } : null;
}

export async function GET(request: NextRequest) {
  const access = checkAccess(request);
  if (!access.ok) return access.response;
  const { shop, orderId, headers } = access;
  const [status, order, settings] = await Promise.all([
    getShipmentStatus(shop, orderId),
    getOrderForShipment(orderId),
    getPostnlSettings(),
  ]);

  let preview: ReturnType<typeof decidePostnlShipmentPlan> | null = null;
  const decimal = /^\d+(?:\.\d{1,2})?$/;
  let realOrderValueCents: number | null = null;
  if (order && order.lineItems.length > 0 && order.lineItems.every(item => decimal.test(item.price) && !item.giftCard)) {
    realOrderValueCents = order.lineItems.reduce((sum, item) => sum + Math.round(Number(item.price) * 100) * item.quantity, 0);
    preview = decidePostnlShipmentPlan(settings, realOrderValueCents, order.shippingAddress?.countryCode);
  }

  // Live recalculation for the sandbox-only "simulated productwaarde" field
  // in the extension — exactly the same decideInsurance() the real
  // shipment and the sandbox test itself use, just not yet submitted to
  // PostNL. Only computed in test mode; in production this parameter is
  // ignored entirely, so there is no way for a simulated value to influence
  // anything production-facing even if sent by mistake.
  let simulatedPreview: ReturnType<typeof decideInsurance> | null = null;
  const simulatedValueParam = request.nextUrl.searchParams.get("simulatedValueCents");
  if (settings.testMode && simulatedValueParam) {
    const simulatedValueCents = Number(simulatedValueParam);
    if (Number.isSafeInteger(simulatedValueCents) && simulatedValueCents > 0 && simulatedValueCents <= 10_000_00) {
      simulatedPreview = decideInsurance(settings, simulatedValueCents);
    }
  }

  return NextResponse.json({
    shipment: withLabelPath(shop, orderId, status),
    order: order ? {
      name: order.name,
      currency: order.currency,
      lineItems: order.lineItems,
      shippingAddress: order.shippingAddress,
      email: order.email,
      phone: order.phone,
    } : null,
    preview,
    realOrderValueCents,
    simulatedPreview,
    labelFormat: settings.labelFormat,
    testMode: settings.testMode,
  }, { headers });
}

export async function POST(request: NextRequest) {
  const access = checkAccess(request);
  if (!access.ok) return access.response;
  const { shop, orderId, headers } = access;
  try {
    if (request.nextUrl.searchParams.get("action") === "verify") {
      const status = await recheckShipmentRegistration(shop, orderId);
      return NextResponse.json({ shipment: withLabelPath(shop, orderId, status) }, { headers });
    }
    const status = await createShipmentForOrder(shop, orderId);
    return NextResponse.json({ shipment: withLabelPath(shop, orderId, status) }, { headers });
  } catch (err) {
    console.error("[postnl-route]", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "De PostNL-zending kon niet worden verwerkt. Probeer het opnieuw." }, { status: 500, headers });
  }
}
