/**
 * iSelectPay TEST — GET /api/iselectpay/qr?reference=ISP-...
 * Geeft de SEPA/EPC QR-code als PNG-afbeelding terug voor een betaalverzoek.
 */
import { NextRequest, NextResponse } from "next/server";
import { getPaymentRequest } from "@/lib/iselectpay/paymentService";
import { generateEpcQrPngBuffer } from "@/lib/iselectpay/sepaQr";
import { consumeRateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const rate = consumeRateLimit(`iselectpay:qr:${ip}`, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Te veel verzoeken, probeer het zo opnieuw." }, { status: 429 });
  }

  const reference = req.nextUrl.searchParams.get("reference");
  if (!reference || !/^ISP-[A-Z0-9-]{1,40}$/.test(reference)) {
    return NextResponse.json({ error: "Ongeldig of ontbrekend betalingskenmerk." }, { status: 400 });
  }

  const request = await getPaymentRequest(reference);
  if (!request) {
    return NextResponse.json({ error: "Betaalverzoek niet gevonden." }, { status: 404 });
  }

  try {
    const png = await generateEpcQrPngBuffer({
      beneficiaryName: request.beneficiary_name,
      beneficiaryIban: request.beneficiary_iban,
      amountCents: request.amount_cents,
      currencyCode: request.currency_code,
      remittanceReference: request.payment_reference,
    });
    return new NextResponse(png, { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-store" } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onbekende fout bij QR-generatie.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
