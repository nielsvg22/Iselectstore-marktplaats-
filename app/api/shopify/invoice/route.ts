import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { query } from "@/lib/db";
import { invoicePdfPath } from "@/lib/invoices/pdfLink";
import { INVOICE_TEST_RECIPIENT } from "@/lib/invoices/testRecipient";
import { handleExtensionOptions } from "@/lib/http/extensionCors";

export const dynamic = "force-dynamic";
export const OPTIONS = handleExtensionOptions;

export async function GET(request: NextRequest) {
  const auth = authenticateExtensionRequest(request);
  if (!auth.ok) return auth.response;
  const headers = { ...auth.headers, "Cache-Control": "private, no-store" };
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const orderId = request.nextUrl.searchParams.get("id") || "";
  if (!shop || !auth.claims.sub || new URL(auth.claims.dest).host !== shop) {
    return NextResponse.json({ error: "Geen toegang tot deze winkel." }, { status: 403, headers });
  }
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) {
    return NextResponse.json({ error: "Ongeldige bestelling." }, { status: 400, headers });
  }

  const [invoice] = await query<{
    invoice_number: string; status: string; sent_at: string | null;
  }>(`SELECT invoice_number, status, sent_at
    FROM order_invoices WHERE shop_domain = $1 AND order_id = $2`, [shop, orderId]);
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  return NextResponse.json({
    invoice: invoice ? { ...invoice, pdf_path: secret ? invoicePdfPath(shop, orderId, secret) : null } : null,
  }, { headers });
}

export async function POST(request: NextRequest) {
  const auth = authenticateExtensionRequest(request);
  if (!auth.ok) return auth.response;
  const headers = { ...auth.headers, "Cache-Control": "private, no-store" };
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const orderId = request.nextUrl.searchParams.get("id") || "";
  if (!shop || !auth.claims.sub || new URL(auth.claims.dest).host !== shop) {
    return NextResponse.json({ error: "Geen toegang tot deze winkel." }, { status: 403, headers });
  }
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) {
    return NextResponse.json({ error: "Ongeldige bestelling." }, { status: 400, headers });
  }

  if (request.nextUrl.searchParams.get("action") === "resend") {
    const [invoice] = await query<{ status: string }>(`UPDATE order_invoices
      SET status = 'pending', first_attempt_at = NULL, next_attempt_at = now(),
          delivery_revision = delivery_revision + 1
      WHERE shop_domain = $1 AND order_id = $2 AND lower(btrim(email)) = $3
        AND ((status = 'sent' AND sent_at <= now() - interval '30 seconds')
          OR (status = 'review' AND first_attempt_at <= now() - interval '2 minutes'))
      RETURNING status`, [shop, orderId, INVOICE_TEST_RECIPIENT]);
    if (!invoice) return NextResponse.json({ error: "Opnieuw verzenden is nu niet beschikbaar. Wacht tot de vorige poging is afgerond." }, { status: 409, headers });
    return NextResponse.json({ status: invoice.status }, { headers });
  }

  // Keep the previous print action available for existing extension sessions.
  const [job] = await query<{ id: number }>(`INSERT INTO print_jobs (order_number, pdf_data, source)
    SELECT invoice_number, pdf_data, 'shopify-invoice' FROM order_invoices
    WHERE shop_domain = $1 AND order_id = $2 RETURNING id`, [shop, orderId]);
  if (!job) return NextResponse.json({ error: "Er is nog geen factuur." }, { status: 404, headers });
  return NextResponse.json({ printJobId: job.id }, { headers });
}
