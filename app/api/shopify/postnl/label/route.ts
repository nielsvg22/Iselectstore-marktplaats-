import { NextRequest, NextResponse } from "next/server";
import { isValidPostnlLabelLink } from "@/lib/postnl/labelLink";
import { getShipmentLabelPdf } from "@/lib/postnl/shipment";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const params = request.nextUrl.searchParams;
  const order = params.get("id") || "";
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!shop || !secret || !isValidPostnlLabelLink(shop, order, params.get("expiry") || "", params.get("signature") || "", secret)) {
    return new NextResponse("Deze link is ongeldig of verlopen. Open het PostNL-label opnieuw vanuit Shopify.", { status: 401, headers });
  }

  const pdf = await getShipmentLabelPdf(shop, order);
  if (!pdf) return new NextResponse("Label niet gevonden.", { status: 404, headers });
  return new NextResponse(new Uint8Array(pdf), { headers: {
    ...headers, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="postnl-label.pdf"`,
    "X-Content-Type-Options": "nosniff",
  } });
}
