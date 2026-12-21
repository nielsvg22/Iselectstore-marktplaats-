import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { createShipmentForOrder } from "@/lib/postnl/shipment";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One-off manual retry: re-runs the normal createShipmentForOrder() flow
 * for a single order — the exact same function the Shopify order-action
 * extension's "Aanmelden bij PostNL"/"Opnieuw proberen" button calls, just
 * reachable with the admin password instead of a Shopify extension JWT.
 * Only useful for a row stuck in a retryable state (e.g. 'blocked') —
 * createShipmentForOrder's own idempotency guard refuses to touch a row
 * already 'confirmed', 'pending', or 'submission_uncertain'.
 */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { orderId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  const { orderId } = body;
  if (!orderId || !/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) {
    return NextResponse.json({ error: "orderId (gid) is verplicht." }, { status: 400 });
  }

  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "SHOPIFY_STORE_DOMAIN ontbreekt." }, { status: 500 });

  try {
    const status = await createShipmentForOrder(shop, orderId);
    return NextResponse.json({ ok: true, status });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 400 });
  }
}
