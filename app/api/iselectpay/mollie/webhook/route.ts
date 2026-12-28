/**
 * iSelectPay TEST — POST /api/iselectpay/mollie/webhook
 * Mollie's webhook-contract: een form-encoded body met uitsluitend `id`
 * (het Mollie-betalings-ID) — nooit de status zelf, die moeten we altijd
 * apart ophalen bij Mollie (voorkomt dat een vervalste callback-body
 * status kan voorliegen). Zoekt het bijbehorende betaalverzoek op het
 * opgeslagen mollie_payment_id en laat de normale, race-veilige
 * checkAndProcessPayment-logica de rest doen.
 */
import { NextRequest, NextResponse } from "next/server";
import { iselectPayQuery } from "@/lib/iselectpay/db";
import { checkAndProcessPayment, isMollieMode } from "@/lib/iselectpay/paymentService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isMollieMode()) {
    return NextResponse.json({ error: "Mollie-modus is niet ingeschakeld." }, { status: 400 });
  }

  const form = await req.formData().catch(() => null);
  const mollieId = form?.get("id");
  if (!mollieId || typeof mollieId !== "string") {
    return NextResponse.json({ error: "Ontbrekend Mollie-betalings-ID." }, { status: 400 });
  }

  const rows = await iselectPayQuery<{ payment_reference: string }>(
    `SELECT payment_reference FROM iselectpay_payment_request WHERE mollie_payment_id = $1`,
    [mollieId]
  );
  const reference = rows[0]?.payment_reference;
  if (!reference) {
    // Onbekend betalings-ID — niets van ons, geen fout teruggeven (Mollie retryt anders onnodig).
    return NextResponse.json({ ok: true, skipped: true });
  }

  await checkAndProcessPayment(reference).catch(() => {
    // checkAndProcessPayment logt zijn eigen fouten al in de audit log — hier
    // alsnog 200 teruggeven zodat Mollie niet eindeloos blijft retryen op iets
    // dat bij de volgende reguliere statuscheck toch opnieuw wordt geprobeerd.
  });

  return NextResponse.json({ ok: true });
}
