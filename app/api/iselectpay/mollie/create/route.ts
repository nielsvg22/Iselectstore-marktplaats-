/**
 * iSelectPay TEST — POST /api/iselectpay/mollie/create
 * Maakt (idempotent) de Mollie-iDEAL-betaling aan voor een bestaand
 * betaalverzoek en geeft de checkout-URL terug. Wordt aangeroepen door de
 * Post-Purchase-extensie direct na het plaatsen van de order, VÓÓR de
 * Shopify-bevestigingspagina wordt getoond.
 */
import { NextRequest, NextResponse } from "next/server";
import { ensureMolliePayment, IselectPayError, isMollieMode } from "@/lib/iselectpay/paymentService";
import { consumeRateLimit } from "@/lib/rateLimit";
import { withCors, corsPreflight } from "@/lib/iselectpay/cors";

export const dynamic = "force-dynamic";

function appBaseUrl(): string {
  const url = process.env.ISELECTPAY_TEST_APP_URL;
  if (!url) throw new Error("iSelectPay: ISELECTPAY_TEST_APP_URL is niet ingesteld.");
  return url.replace(/\/$/, "");
}

export async function OPTIONS() {
  return corsPreflight();
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = consumeRateLimit(`iselectpay:mollie-create:${ip}`, 20, 60_000);
  if (!rate.allowed) {
    return withCors(NextResponse.json({ error: "Te veel verzoeken, probeer het zo opnieuw." }, { status: 429 }));
  }

  if (!isMollieMode()) {
    return withCors(NextResponse.json({ error: "Mollie-modus is niet ingeschakeld op deze omgeving." }, { status: 400 }));
  }

  let body: { reference?: unknown };
  try {
    body = await req.json();
  } catch {
    return withCors(NextResponse.json({ error: "Ongeldige request body." }, { status: 400 }));
  }

  const reference = String(body.reference || "");
  if (!reference || !/^ISP-[A-Z0-9-]{1,40}$/.test(reference)) {
    return withCors(NextResponse.json({ error: "Ongeldig of ontbrekend betalingskenmerk." }, { status: 400 }));
  }

  try {
    const base = appBaseUrl();
    const { checkoutUrl } = await ensureMolliePayment(
      reference,
      `${base}/iselectpay/mollie/return?reference=${encodeURIComponent(reference)}`,
      `${base}/api/iselectpay/mollie/webhook`
    );
    return withCors(NextResponse.json({ ok: true, checkoutUrl }));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onbekende fout.";
    const status = err instanceof IselectPayError ? 400 : 502;
    return withCors(NextResponse.json({ error: message }, { status }));
  }
}
