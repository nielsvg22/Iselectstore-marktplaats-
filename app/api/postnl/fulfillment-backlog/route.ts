import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { query } from "@/lib/db";
import { getOrderForShipment } from "@/lib/shopify/client";
import { recheckShipmentRegistration, attemptAutoFulfillment } from "@/lib/postnl/shipment";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * One-off backlog tool for the automatic-fulfilment feature (see
 * attemptAutoFulfillment() in lib/postnl/shipment.ts): lists real, confirmed
 * PostNL shipments that are not yet marked "Fulfilled" in Shopify, so a
 * human can review the exact list before anything gets marked automatically
 * — per the explicit requirement that existing orders only get fulfilled
 * after verification AND a deliberate go-ahead, never silently in bulk.
 *
 * GET: read-only report (shop_domain, order_id/name, barcode, our stored
 * registration/fulfillment status, and the order's LIVE Shopify fulfilment
 * status — in case Twan already fulfilled it by hand, which must never be
 * touched or duplicated).
 *
 * POST { orderIds: string[] }: re-verifies and attempts fulfilment for
 * exactly the given order ids — never "all of them" implicitly, so a
 * review step always sits between the GET report and this action.
 */
export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "SHOPIFY_STORE_DOMAIN ontbreekt." }, { status: 500 });

  const rows = await query<{
    order_id: string; order_name: string | null; barcode: string | null; tracking_url: string | null;
    registration_status: string; verification_blocked: boolean; fulfillment_status: string;
    fulfillment_error: string | null; fulfillment_attempts: number; created_at: string;
  }>(
    `SELECT order_id, order_name, barcode, tracking_url, registration_status, verification_blocked,
            fulfillment_status, fulfillment_error, fulfillment_attempts, created_at
     FROM postnl_shipments
     WHERE shop_domain = $1 AND status = 'confirmed' AND fulfillment_status != 'fulfilled'
     ORDER BY created_at ASC`,
    [shop]
  );

  const items = await Promise.all(
    rows.map(async (row) => {
      const order = await getOrderForShipment(row.order_id).catch(() => null);
      return {
        orderId: row.order_id,
        orderName: row.order_name,
        barcode: row.barcode,
        trackingUrl: row.tracking_url,
        registrationStatus: row.registration_status,
        verificationBlocked: row.verification_blocked,
        fulfillmentStatus: row.fulfillment_status,
        fulfillmentError: row.fulfillment_error,
        fulfillmentAttempts: row.fulfillment_attempts,
        createdAt: row.created_at,
        shopifyFulfillmentStatus: order?.fulfillmentStatus ?? "unknown (order niet gevonden)",
      };
    })
  );

  return NextResponse.json({ count: items.length, items });
}

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  if (!shop) return NextResponse.json({ error: "SHOPIFY_STORE_DOMAIN ontbreekt." }, { status: 500 });

  let body: { orderIds?: string[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  const orderIds = body.orderIds;
  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    return NextResponse.json({ error: "orderIds (niet-lege array) is verplicht." }, { status: 400 });
  }

  const results = [];
  for (const orderId of orderIds) {
    await recheckShipmentRegistration(shop, orderId);
    const outcome = await attemptAutoFulfillment(shop, orderId);
    results.push({ orderId, outcome });
  }

  return NextResponse.json({ results });
}
