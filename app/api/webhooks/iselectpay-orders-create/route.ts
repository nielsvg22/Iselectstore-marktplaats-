/**
 * iSelectPay TEST — webhook `orders/create` van de testwinkel.
 *
 * Veiliger alternatief voor het direct client-side aanroepen van
 * /api/iselectpay/create: Shopify roept dit server-to-server aan met een
 * geverifieerde HMAC-handtekening (sectie 9: "webhookverificatie"), dus een
 * betaalverzoek kan niet vanaf de client voor een willekeurige order worden
 * geforceerd. Reageert alleen op orders waarvan de gekozen betaalmethode
 * "iSelectPay" bevat (handmatige betaalmethode-naam) — andere orders
 * (bijv. Shopify Payments-testorders) worden genegeerd.
 */
import { NextRequest, NextResponse } from "next/server";
import { verifyShopifyWebhookHmac } from "@/lib/soldImage/webhookAuth";
import { assertAllowedStoreDomain, IselectPayProductionGuardError } from "@/lib/iselectpay/guard";
import { createPaymentRequest, IselectPayError } from "@/lib/iselectpay/paymentService";
import { logIselectPayAudit } from "@/lib/iselectpay/db";

export const dynamic = "force-dynamic";

interface ShopifyOrderWebhookPayload {
  id: number;
  email?: string | null;
  payment_gateway_names?: string[];
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const shopDomain = req.headers.get("x-shopify-shop-domain") || "";
  const secret = process.env.ISELECTPAY_TEST_SHOPIFY_WEBHOOK_SECRET;

  try {
    assertAllowedStoreDomain(shopDomain);
  } catch (err) {
    if (err instanceof IselectPayProductionGuardError) {
      // Nooit een gedetailleerde foutmelding teruggeven aan een onbekende afzender.
      return NextResponse.json({ error: "Geweigerd." }, { status: 403 });
    }
    throw err;
  }

  if (!secret || !verifyShopifyWebhookHmac(rawBody, req.headers.get("x-shopify-hmac-sha256"), secret)) {
    await logIselectPayAudit({ shopDomain, action: "webhook_orders_create", result: "error", message: "Ongeldige of ontbrekende HMAC-handtekening — webhook geweigerd." });
    return NextResponse.json({ error: "Ongeldige handtekening." }, { status: 401 });
  }

  let payload: ShopifyOrderWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Ongeldige payload." }, { status: 400 });
  }

  const usesIselectPay = (payload.payment_gateway_names ?? []).some((name) => name.toLowerCase().includes("iselectpay"));
  if (!usesIselectPay) {
    return NextResponse.json({ ok: true, skipped: true });
  }

  try {
    const request = await createPaymentRequest({
      shopDomain,
      orderGid: `gid://shopify/Order/${payload.id}`,
      customerEmail: payload.email ?? null,
    });
    return NextResponse.json({ ok: true, paymentReference: request.payment_reference });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onbekende fout.";
    await logIselectPayAudit({ shopDomain, action: "webhook_orders_create", result: "error", message });
    const status = err instanceof IselectPayError ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
