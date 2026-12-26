/**
 * iSelectPay TEST — POST /api/iselectpay/mock-scenario
 * Admin-wachtwoord-gated testroute: kiest welk mock-bankscenario wordt
 * afgespeeld voor een betaalverzoek (zie lib/iselectpay/banking/mockAdapter.ts).
 * Uitsluitend voor testdoeleinden — bestaat niet in een productieversie.
 */
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { setMockScenario, IselectPayError } from "@/lib/iselectpay/paymentService";
import type { MockScenario } from "@/lib/iselectpay/banking/mockAdapter";

export const dynamic = "force-dynamic";

const VALID_SCENARIOS: MockScenario[] = ["success", "underpaid", "overpaid", "wrong_reference", "duplicate", "delayed", "cancelled", "expired", "none"];

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { paymentReference?: unknown; scenario?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige request body." }, { status: 400 });
  }

  const paymentReference = String(body.paymentReference || "");
  const scenario = String(body.scenario || "") as MockScenario;
  if (!paymentReference || !VALID_SCENARIOS.includes(scenario)) {
    return NextResponse.json({ error: `scenario moet een van de volgende zijn: ${VALID_SCENARIOS.join(", ")}` }, { status: 400 });
  }

  try {
    await setMockScenario(paymentReference, scenario);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Onbekende fout.";
    const status = err instanceof IselectPayError ? 404 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
