import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { isValidInvoicePdfLink } from "@/lib/invoices/pdfLink";

export const dynamic = "force-dynamic";

/** Serves the PDF's page-1 PNG so the Admin UI extension can show a preview
 * inline (its sandbox has no PDF viewer / iframe support). */
export async function GET(request: NextRequest) {
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const params = request.nextUrl.searchParams;
  const order = params.get("id") || "";
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!shop || !secret || !isValidInvoicePdfLink(shop, order, params.get("expiry") || "", params.get("signature") || "", secret)) {
    return new NextResponse("Deze link is ongeldig of verlopen. Klik op Vernieuwen in Shopify en open de factuur opnieuw.", { status: 401, headers });
  }

  const [invoice] = await query<{ preview_png: Buffer | null }>(
    "SELECT preview_png FROM order_invoices WHERE shop_domain = $1 AND order_id = $2", [shop, order]
  );
  if (!invoice?.preview_png) return new NextResponse("Voorbeeld niet gevonden.", { status: 404, headers });
  return new NextResponse(new Uint8Array(invoice.preview_png), { headers: {
    ...headers, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff",
  } });
}
