import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isValidInvoicePdfLink } from "@/lib/invoices/pdfLink";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const params = request.nextUrl.searchParams;
  const order = params.get("id") || "";
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!shop || !secret || !isValidInvoicePdfLink(shop, order, params.get("expiry") || "", params.get("signature") || "", secret)) {
    return new NextResponse("Deze link is ongeldig of verlopen. Klik op Vernieuwen in Shopify en open de factuur opnieuw.", { status: 401, headers });
  }

  const [invoice] = await query<{ invoice_number: string; pdf_data: Buffer }>(
    "SELECT invoice_number, pdf_data FROM order_invoices WHERE shop_domain = $1 AND order_id = $2", [shop, order]
  );
  if (!invoice) return new NextResponse("Factuur niet gevonden.", { status: 404, headers });
  const filename = invoice.invoice_number.replace(/[^\w-]/g, "_");
  return new NextResponse(new Uint8Array(invoice.pdf_data), { headers: {
    ...headers, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${filename}.pdf"`,
    "X-Content-Type-Options": "nosniff",
  } });
}
