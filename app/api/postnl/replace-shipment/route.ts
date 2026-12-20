import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { voidUnusableShipmentAndRecreate } from "@/lib/postnl/shipment";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One-off manual recovery for a confirmed PostNL shipment whose label PDF was
 * lost beyond recovery (see voidUnusableShipmentAndRecreate()'s header
 * comment in shipment.ts). Archives the old, now-unusable barcode/registration
 * into postnl_shipment_voids for a clean audit trail, then submits a
 * genuinely NEW, real PostNL shipment for the same order through the normal
 * createShipmentForOrder() flow — never silently; this creates a second
 * real, billable shipment at PostNL, so it must only be called with an
 * explicit, informed go-ahead for this specific order.
 */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { orderId?: string; reason?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  const { orderId, reason } = body;
  if (!orderId || !/^gid:\/\/shopify\/Order\/\d+$/.test(orderId) || !reason?.trim()) {
    return NextResponse.json({ error: "orderId (gid) en reason zijn verplicht." }, { status: 400 });
  }

  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "SHOPIFY_STORE_DOMAIN ontbreekt." }, { status: 500 });

  try {
    const status = await voidUnusableShipmentAndRecreate(shop, orderId, reason.trim());
    return NextResponse.json({ ok: true, status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 400 });
  }
}
