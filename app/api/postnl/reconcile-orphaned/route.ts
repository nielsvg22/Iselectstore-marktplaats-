import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { reconcileOrphanedPendingShipment } from "@/lib/postnl/shipment";

export const dynamic = "force-dynamic";

/**
 * One-off manual recovery: reconciles a shipment stuck in 'pending' (see
 * reconcileOrphanedPendingShipment()'s own header comment in shipment.ts —
 * created at PostNL but our own response was never received, e.g. a server
 * restart mid-request) with a barcode a human found in PostNL's own portal.
 * Never creates a new shipment — only updates our record of one that
 * already, genuinely exists at PostNL.
 */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { orderId?: string; barcode?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  const { orderId, barcode } = body;
  if (!orderId || !/^gid:\/\/shopify\/Order\/\d+$/.test(orderId) || !barcode?.trim()) {
    return NextResponse.json({ error: "orderId (gid) en barcode zijn verplicht." }, { status: 400 });
  }

  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "SHOPIFY_STORE_DOMAIN ontbreekt." }, { status: 500 });

  try {
    const status = await reconcileOrphanedPendingShipment(shop, orderId, barcode.trim());
    return NextResponse.json({ ok: true, status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 400 });
  }
}
