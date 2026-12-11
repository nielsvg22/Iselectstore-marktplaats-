import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { query } from "@/lib/db";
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
  return NextResponse.json({ invoice: invoice ?? null }, { headers });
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

  const [job] = await query<{ id: number }>(`INSERT INTO print_jobs (order_number, pdf_data, source)
    SELECT invoice_number, pdf_data, 'shopify-invoice' FROM order_invoices
    WHERE shop_domain = $1 AND order_id = $2 RETURNING id`, [shop, orderId]);
  if (!job) return NextResponse.json({ error: "Er is nog geen factuur." }, { status: 404, headers });
  return NextResponse.json({ printJobId: job.id }, { headers });
}
