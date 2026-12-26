/**
 * iSelectPay TEST — POST /api/iselectpay/admin/refund
 * Registreert een (mock) terugbetaling voor een betaalverzoek — uitsluitend
 * boekhoudkundige registratie in de testdatabase, er wordt NOOIT echt geld
 * verwerkt (sectie 6/9).
 */
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { iselectPayQuery, logIselectPayAudit } from "@/lib/iselectpay/db";
import type { PaymentRequestRow } from "@/lib/iselectpay/paymentService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { paymentReference?: unknown; amountCents?: unknown; reason?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige request body." }, { status: 400 });
  }

  const paymentReference = String(body.paymentReference || "");
  const amountCents = Number(body.amountCents);
  if (!paymentReference || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
    return NextResponse.json({ error: "paymentReference en een positief amountCents zijn verplicht." }, { status: 400 });
  }

  const rows = await iselectPayQuery<PaymentRequestRow>(`SELECT * FROM iselectpay_payment_request WHERE payment_reference = $1`, [paymentReference]);
  const request = rows[0];
  if (!request) return NextResponse.json({ error: "Betaalverzoek niet gevonden." }, { status: 404 });
  if (request.status !== "paid") {
    return NextResponse.json({ error: "Alleen een betaald verzoek kan (mock) terugbetaald worden." }, { status: 400 });
  }

  await iselectPayQuery(
    `INSERT INTO iselectpay_refund (payment_request_id, amount_cents, reason, status) VALUES ($1,$2,$3,'completed')`,
    [request.id, amountCents, String(body.reason || "") || null]
  );
  await logIselectPayAudit({
    paymentRequestId: request.id,
    shopDomain: request.shop_domain,
    action: "refund",
    result: "ok",
    message: `Mock-terugbetaling van €${(amountCents / 100).toFixed(2)} geregistreerd (geen echt geld verwerkt).`,
  });

  return NextResponse.json({ ok: true });
}
