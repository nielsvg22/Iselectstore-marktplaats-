import { query } from "../db";
import { automaticPostnlRates, isAutomaticPostnlEnabled } from "./autoEligibility";
import { getPostnlSettings } from "./settingsService";
import { createShipmentForOrder, recheckShipmentRegistration, attemptAutoFulfillment, flagStalePendingPostnlShipments } from "./shipment";
import { claimPrintstationLabelRecheck, productionPrintingEnabled } from "../printMobile/production";

export async function enqueuePaidPostnlOrder(shop: string, orderId: string, orderName: string, shippingTitles: string[]) {
  if (!isAutomaticPostnlEnabled() || !shippingTitles.some(title => automaticPostnlRates().includes(title))) return;
  const settings = await getPostnlSettings();
  await query(`INSERT INTO postnl_shipments (shop_domain, order_id, order_name, status, test_mode)
    VALUES ($1, $2, $3, 'auto_queued', $4) ON CONFLICT (shop_domain, order_id) DO NOTHING`,
  [shop, orderId, orderName, settings.testMode]);
}

export async function processNextAutomaticPostnlOrder(shop: string): Promise<boolean> {
  if (!isAutomaticPostnlEnabled()) return false;
  const [job] = await query<{ order_id: string; test_mode: boolean }>(`UPDATE postnl_shipments
    SET status = 'auto_checking', updated_at = now()
    WHERE (shop_domain, order_id) = (
      SELECT shop_domain, order_id FROM postnl_shipments WHERE shop_domain = $1
        AND (status = 'auto_queued' OR (status = 'auto_checking' AND updated_at < now() - interval '3 minutes'))
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    RETURNING order_id, test_mode`, [shop]);
  if (!job) return false;

  await createShipmentForOrder(shop, job.order_id, { testMode: job.test_mode });
  return true;
}


export async function recheckNextPrintstationPostnlLabel(shop: string): Promise<boolean> {
  if (!productionPrintingEnabled()) return false;
  const orderId = await claimPrintstationLabelRecheck(shop);
  if (!orderId) return false;

  await recheckShipmentRegistration(shop, orderId);
  return true;
}

/**
 * Reconciliation job for automatic fulfilment (see attemptAutoFulfillment()
 * in shipment.ts): picks up one confirmed shipment that still needs to be
 * marked "Fulfilled" — either because verification hadn't settled yet when
 * the shipment was created (PostNL's Shipping Status indexing delay), or
 * because an earlier Shopify fulfillmentCreate call failed and needs a
 * retry. Re-checks registration first (cheap, idempotent) so a shipment
 * that only just became verifiable gets picked up without waiting for a
 * human to click "Status controleren". Capped retries happen inside
 * attemptAutoFulfillment itself (MAX_FULFILLMENT_ATTEMPTS).
 */
export async function processNextPendingPostnlFulfillment(shop: string): Promise<boolean> {
  const [job] = await query<{ order_id: string }>(
    `UPDATE postnl_shipments SET updated_at = now()
     WHERE (shop_domain, order_id) = (
       SELECT shop_domain, order_id FROM postnl_shipments
       WHERE shop_domain = $1 AND status = 'confirmed'
         AND fulfillment_status IN ('pending_verification', 'error')
         AND fulfillment_attempts < 5
         AND updated_at < now() - interval '2 minutes'
       ORDER BY updated_at LIMIT 1 FOR UPDATE SKIP LOCKED
     )
     RETURNING order_id`,
    [shop]
  );
  if (!job) return false;

  await recheckShipmentRegistration(shop, job.order_id);
  await attemptAutoFulfillment(shop, job.order_id);
  return true;
}

/**
 * See flagStalePendingPostnlShipments()'s own header comment in shipment.ts.
 * Run on every cron tick — cheap (a single UPDATE ... WHERE, normally
 * touching zero rows) and keeps a server-restart-orphaned submission from
 * sitting silently forever instead of surfacing for a human to check.
 */
export async function reconcileStalePostnlPendingShipments(shop: string): Promise<number> {
  return flagStalePendingPostnlShipments(shop);
}
