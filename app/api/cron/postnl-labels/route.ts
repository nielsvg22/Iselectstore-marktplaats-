import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { processNextAutomaticPostnlOrder } from "@/lib/postnl/autoQueue";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret || ""}`);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: "Ongeldige autorisatie." }, { status: 401 });
  }
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "Shopify-winkel ontbreekt." }, { status: 503 });
  try {
    return NextResponse.json({ processed: await processNextAutomaticPostnlOrder(shop) });
  } catch {
    return NextResponse.json({ error: "De automatische PostNL-controle kon niet worden afgerond." }, { status: 503 });
  }
}
