import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { claimPrintstationOrder, finishPrintstationOrder, getPrintstationPdf, productionPrintingEnabled } from "@/lib/printMobile/production";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const isToken = (token: unknown): token is string =>
  typeof token === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token);

export async function POST(request: NextRequest) {
  const authError = checkAdminPassword(request);
  if (authError) return authError;
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop || !productionPrintingEnabled()) return NextResponse.json({ enabled: false, job: null }, { headers });
  const body = await request.json().catch(() => null);
  if (body && isToken(body.token) && ["submitted", "opened", "review"].includes(body.outcome)) {
    await finishPrintstationOrder(shop, body.token, body.outcome);
    return NextResponse.json({ ok: true }, { headers });
  }
  if (!Array.isArray(body?.kinds)) return NextResponse.json({ error: "Ongeldige aanvraag." }, { status: 400, headers });
  const kinds = (["invoice", "label"] as const).filter(kind => body.kinds.includes(kind));
  const job = kinds.length ? await claimPrintstationOrder(shop, kinds) : null;
  return NextResponse.json({ enabled: true, job }, { headers });
}

export async function GET(request: NextRequest) {
  const authError = checkAdminPassword(request);
  if (authError) return authError;
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const token = request.nextUrl.searchParams.get("token");
  if (!shop || !productionPrintingEnabled() || !isToken(token)) return new NextResponse(null, { status: 404, headers });
  const pdf = await getPrintstationPdf(shop, token);
  if (!pdf) return new NextResponse(null, { status: 404, headers });
  return new NextResponse(new Uint8Array(pdf), { headers: { ...headers, "Content-Type": "application/pdf" } });
}
