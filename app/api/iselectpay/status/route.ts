/**
 * iSelectPay TEST — GET /api/iselectpay/status?reference=ISP-...
 * Door het betaalscherm gepolld om de actuele status te tonen, en triggert
 * tegelijk een check tegen de (mock-)bank (sectie 7/8: "Na betaling
 * controleert iSelectPay de ontvangst" / "De bestelling wordt automatisch
 * bijgewerkt naar betaald").
 */
import { NextRequest, NextResponse } from "next/server";
import { checkAndProcessPayment, getPaymentRequest, IselectPayError } from "@/lib/iselectpay/paymentService";
import { consumeRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = consumeRateLimit(`iselectpay:status:${ip}`, 120, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Te veel verzoeken, probeer het zo opnieuw." }, { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } });
  }

  const reference = req.nextUrl.searchParams.get("reference");
  if (!reference || !/^ISP-[A-Z0-9-]{1,40}$/.test(reference)) {
    return NextResponse.json({ error: "Ongeldig of ontbrekend betalingskenmerk." }, { status: 400 });
  }

  try {
    const result = await checkAndProcessPayment(reference);
    const current = await getPaymentRequest(reference);
    return NextResponse.json({
      ok: true,
      status: result.status,
      message: result.message,
      amountCents: current?.amount_cents,
      receivedAmountCents: current?.received_amount_cents,
      currencyCode: current?.currency_code,
      expiresAt: current?.expires_at,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onbekende fout.";
    const status = err instanceof IselectPayError ? (err.code === "not_found" ? 404 : 400) : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
