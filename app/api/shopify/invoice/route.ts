import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { query } from "@/lib/db";
import { invoicePdfPath, invoicePreviewPath } from "@/lib/invoices/pdfLink";
import { createInvoiceFromOrder } from "@/lib/invoices/fromOrder";
import { FORMER_INVOICE_TEST_RECIPIENT } from "@/lib/invoices/recipients";
import { handleExtensionOptions } from "@/lib/http/extensionCors";
import { getOrderForInvoice } from "@/lib/shopify/client";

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

  const select = `SELECT invoice_number, CASE WHEN status = 'pending' AND NOT delivery_authorized THEN 'draft' ELSE status END AS status, sent_at FROM order_invoices WHERE shop_domain = $1 AND order_id = $2`;
  let [invoice] = await query<{ invoice_number: string; status: string; sent_at: string | null }>(select, [shop, orderId]);
  let reason: string | undefined;

  // Until it's actually been e-mailed, an invoice is a draft: rebuild it
  // from the order's current Shopify line items every time it's opened, so
  // adding or removing a line (or fixing an address) before sending shows up
  // immediately instead of only the first time an invoice is generated.
  if (!invoice || invoice.status !== "sent") {
    try {
      const order = await getOrderForInvoice(orderId);
      const result = order ? await createInvoiceFromOrder(shop, order) : { created: false as const, reason: "order-not-found" };
      if (result.created) {
        [invoice] = await query<{ invoice_number: string; status: string; sent_at: string | null }>(select, [shop, orderId]);
      } else if (!invoice) {
        reason = result.reason;
      }
    } catch (err) {
      console.error("[invoice-on-demand]", err instanceof Error ? err.message : err);
      // A transient failure to refresh shouldn't hide an invoice that
      // already existed — just keep showing the last good version.
      if (!invoice) reason = "generation-failed";
    }
  }

  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  return NextResponse.json({
    invoice: invoice ? {
      ...invoice,
      pdf_path: secret ? invoicePdfPath(shop, orderId, secret) : null,
      preview_path: secret ? invoicePreviewPath(shop, orderId, secret) : null,
    } : null,
    reason: invoice ? undefined : reason,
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
      SET status = 'pending', delivery_authorized = true, first_attempt_at = NULL, next_attempt_at = now(),
          delivery_revision = delivery_revision + 1
      WHERE shop_domain = $1 AND order_id = $2 AND lower(btrim(email)) <> $3 AND invoice_number NOT LIKE 'TEST-%'
        AND ((status = 'sent' AND sent_at <= now() - interval '30 seconds')
          OR (status = 'review' AND first_attempt_at <= now() - interval '2 minutes')
          OR (status = 'pending' AND NOT delivery_authorized AND first_attempt_at IS NULL))
      RETURNING status`, [shop, orderId, FORMER_INVOICE_TEST_RECIPIENT]);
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
