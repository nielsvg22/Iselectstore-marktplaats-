/**
 * iSelectPay TEST — POST /api/iselectpay/create
 * Maakt (idempotent) een betaalverzoek aan voor een Shopify-order op de
 * testwinkel. Wordt aangeroepen door de Order Status/Thank You-extensie
 * direct na checkout (order bestaat al, status onbetaald — zie sectie 3).
 */
import { NextRequest, NextResponse } from "next/server";
import { assertAllowedStoreDomain, IselectPayProductionGuardError } from "@/lib/iselectpay/guard";
import { createPaymentRequest, IselectPayError } from "@/lib/iselectpay/paymentService";
import { logIselectPayAudit } from "@/lib/iselectpay/db";
import { consumeRateLimit } from "@/lib/rateLimit";
import { withCors, corsPreflight } from "@/lib/iselectpay/cors";

export const dynamic = "force-dynamic";

export async function OPTIONS() {
  return corsPreflight();
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = consumeRateLimit(`iselectpay:create:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return withCors(NextResponse.json({ error: "Te veel verzoeken, probeer het zo opnieuw." }, { status: 429 }));
  }

  let body: { shopDomain?: unknown; orderId?: unknown; customerEmail?: unknown };
  try {
    body = await req.json();
  } catch {
    return withCors(NextResponse.json({ error: "Ongeldige request body." }, { status: 400 }));
  }

  const shopDomain = String(body.shopDomain || "");
  const orderId = String(body.orderId || "");
  if (!orderId) {
    return withCors(NextResponse.json({ error: "orderId is verplicht." }, { status: 400 }));
  }

  try {
    assertAllowedStoreDomain(shopDomain);
  } catch (err) {
    if (err instanceof IselectPayProductionGuardError) {
      return withCors(NextResponse.json({ error: err.message }, { status: 403 }));
    }
    throw err;
  }

  const orderGid = orderId.startsWith("gid://") ? orderId : `gid://shopify/Order/${orderId}`;

  try {
    const request = await createPaymentRequest({
      shopDomain,
      orderGid,
      customerEmail: typeof body.customerEmail === "string" ? body.customerEmail : null,
    });
    return withCors(
      NextResponse.json({
        ok: true,
        paymentReference: request.payment_reference,
        amountCents: request.amount_cents,
        currencyCode: request.currency_code,
        beneficiaryName: request.beneficiary_name,
        beneficiaryIban: request.beneficiary_iban,
        status: request.status,
        expiresAt: request.expires_at,
      })
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onbekende fout.";
    await logIselectPayAudit({ shopDomain, action: "create_payment_request", result: "error", message }).catch(() => {});
    const status = err instanceof IselectPayError ? 400 : 502;
    return withCors(NextResponse.json({ error: message }, { status }));
  }
}
