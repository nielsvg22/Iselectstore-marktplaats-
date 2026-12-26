/**
 * iSelectPay TEST — GET /api/iselectpay/admin/requests
 * Admin-wachtwoord-gated overzicht van alle betaalverzoeken + audit logs,
 * voor het beheerscherm (sectie 6: "overzicht van bestellingen, betaalverzoeken,
 * betaalkenmerken, statussen, ontvangen bedragen, foutmeldingen, refunds en audit logs").
 */
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { iselectPayQuery } from "@/lib/iselectpay/db";
import type { PaymentRequestRow } from "@/lib/iselectpay/paymentService";

export const dynamic = "force-dynamic";

interface AuditRow {
  id: number;
  payment_request_id: string | null;
  shop_domain: string;
  action: string;
  result: string;
  message: string | null;
  created_at: string;
}

export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const requests = await iselectPayQuery<PaymentRequestRow>(`SELECT * FROM iselectpay_payment_request ORDER BY created_at DESC LIMIT 100`);
  const auditLog = await iselectPayQuery<AuditRow>(`SELECT * FROM iselectpay_audit_log ORDER BY created_at DESC LIMIT 200`);

  return NextResponse.json({ ok: true, requests, auditLog });
}
