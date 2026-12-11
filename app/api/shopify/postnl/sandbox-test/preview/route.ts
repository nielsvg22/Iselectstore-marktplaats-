import { NextRequest, NextResponse } from "next/server";
import { isValidSandboxTestLabelLink } from "@/lib/postnl/labelLink";
import { getSandboxTestLabelPreview } from "@/lib/postnl/sandboxTest";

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
  const preview = await getSandboxTestLabelPreview(Number(id));
  if (!preview) return new NextResponse("Labelvoorbeeld niet gevonden.", { status: 404, headers });
  return new NextResponse(new Uint8Array(preview), { headers: {
    ...headers, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff",
  } });
}
