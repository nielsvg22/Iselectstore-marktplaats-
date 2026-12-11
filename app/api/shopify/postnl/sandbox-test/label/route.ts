import { NextRequest, NextResponse } from "next/server";
import { isValidSandboxTestLabelLink } from "@/lib/postnl/labelLink";
import { getSandboxTestLabelPdf } from "@/lib/postnl/sandboxTest";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const params = request.nextUrl.searchParams;
  const id = params.get("id") || "";
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  if (!shop || !secret || !isValidSandboxTestLabelLink(shop, id, params.get("expiry") || "", params.get("signature") || "", secret)) {
    return new NextResponse("Deze link is ongeldig of verlopen.", { status: 401, headers });
  }
  const pdf = await getSandboxTestLabelPdf(Number(id));
  if (!pdf) return new NextResponse("Testlabel niet gevonden.", { status: 404, headers });
  return new NextResponse(new Uint8Array(pdf), { headers: {
    ...headers, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="postnl-sandboxtest-${id}.pdf"`,
    "X-Content-Type-Options": "nosniff",
  } });
}
