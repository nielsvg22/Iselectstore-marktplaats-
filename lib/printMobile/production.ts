import { randomUUID } from "node:crypto";
import { getPool, query } from "../db";

let schema: Promise<unknown> | undefined;
export const productionPrintingEnabled = () => process.env.PRINTSTATION_SHOPIFY_ENABLED === "true";

function ensureSchema() {
  schema ??= (async () => {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(61749013)");
      await client.query(`
        CREATE TABLE IF NOT EXISTS printstation_paid_orders (
          shop_domain text NOT NULL, order_id text NOT NULL, order_name text NOT NULL,
          wants_label boolean NOT NULL, invoice_ready boolean NOT NULL DEFAULT false,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (shop_domain, order_id)
        );
        ALTER TABLE printstation_paid_orders ADD COLUMN IF NOT EXISTS label_recheck_at timestamptz;
        CREATE TABLE IF NOT EXISTS printstation_order_jobs (
          id serial PRIMARY KEY, shop_domain text NOT NULL, order_id text NOT NULL,
          kind text NOT NULL CHECK (kind IN ('invoice', 'label')),
          claim_token uuid NOT NULL UNIQUE,
          status text NOT NULL DEFAULT 'claimed',
          created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
          UNIQUE (shop_domain, order_id, kind)
        );
      `);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  })().catch(error => {
    schema = undefined;
    throw error;
  });
  return schema;
}

export async function registerPrintstationOrder(shop: string, orderId: string, name: string, wantsLabel: boolean) {
  await ensureSchema();
  await query(`INSERT INTO printstation_paid_orders (shop_domain, order_id, order_name, wants_label)
    VALUES ($1, $2, $3, $4) ON CONFLICT (shop_domain, order_id) DO NOTHING`, [shop, orderId, name, wantsLabel]);
}

export async function markPrintstationInvoiceReady(shop: string, orderId: string) {
  await ensureSchema();
  await query(`UPDATE printstation_paid_orders SET invoice_ready = true
    WHERE shop_domain = $1 AND order_id = $2`, [shop, orderId]);
}

/**
 * Reserve a follow-up check for a label that PostNL already issued.
 * Give the initial check time to finish, then back off for older shipments.
 */
export async function claimPrintstationLabelRecheck(shop: string): Promise<string | null> {
  await ensureSchema();
  const [row] = await query<{ order_id: string }>(`
    WITH due AS (
      SELECT p.shop_domain, p.order_id
      FROM printstation_paid_orders p
      JOIN postnl_shipments s USING (shop_domain, order_id)
      WHERE p.shop_domain = $1 AND p.wants_label
        AND s.status = 'confirmed' AND NOT s.test_mode
        AND s.barcode IS NOT NULL AND s.label_pdf IS NOT NULL
        AND s.registration_status IN ('not_checked', 'not_found', 'check_failed')
        AND GREATEST(p.label_recheck_at, s.registration_checked_at, s.updated_at)
          <= now() - CASE WHEN p.created_at < now() - interval '1 hour'
               THEN interval '15 minutes' ELSE interval '1 minute' END
      ORDER BY GREATEST(p.label_recheck_at, s.registration_checked_at, s.updated_at), p.order_id
      LIMIT 1 FOR UPDATE OF p SKIP LOCKED
    )
    UPDATE printstation_paid_orders p SET label_recheck_at = now()
    FROM due WHERE p.shop_domain = due.shop_domain AND p.order_id = due.order_id
    RETURNING p.order_id
  `, [shop]);
  return row?.order_id ?? null;
}

type Kind = "invoice" | "label";

export async function claimPrintstationOrder(shop: string, kinds: Kind[]) {
  await ensureSchema();
  const token = randomUUID();
  const [job] = await query<{ id: number; kind: Kind; orderNumber: string; createdAt: string }>(`
    WITH candidate AS (
      SELECT p.shop_domain, p.order_id, p.order_name, k.kind
      FROM printstation_paid_orders p
      CROSS JOIN (VALUES ('invoice'), ('label')) k(kind)
      WHERE p.shop_domain = $1 AND k.kind = ANY($2::text[])
        AND NOT EXISTS (SELECT 1 FROM printstation_order_jobs j
          WHERE j.shop_domain = p.shop_domain AND j.order_id = p.order_id AND j.kind = k.kind)
        AND ((k.kind = 'invoice' AND p.invoice_ready AND EXISTS (
          SELECT 1 FROM order_invoices i WHERE i.shop_domain = p.shop_domain AND i.order_id = p.order_id
            AND i.pdf_data IS NOT NULL AND i.invoice_number NOT LIKE 'TEST-%'
        )) OR (k.kind = 'label' AND p.wants_label AND EXISTS (
          SELECT 1 FROM postnl_shipments s WHERE s.shop_domain = p.shop_domain AND s.order_id = p.order_id
            AND s.status = 'confirmed' AND NOT s.test_mode AND s.registration_status = 'verified' AND s.verification_blocked = false AND s.label_pdf IS NOT NULL
        )))
      ORDER BY p.created_at, p.order_id, k.kind
      LIMIT 1
    ), claimed AS (
      INSERT INTO printstation_order_jobs (shop_domain, order_id, kind, claim_token)
      SELECT shop_domain, order_id, kind, $3 FROM candidate
      ON CONFLICT (shop_domain, order_id, kind) DO NOTHING
      RETURNING id, shop_domain, order_id, kind, created_at
    )
    SELECT claimed.id, claimed.kind, candidate.order_name AS "orderNumber", claimed.created_at AS "createdAt"
    FROM claimed JOIN candidate USING (shop_domain, order_id, kind)
  `, [shop, kinds, token]);
  return job ? { ...job, token } : null;
}

export async function getPrintstationPdf(shop: string, token: string) {
  await ensureSchema();
  const [row] = await query<{ pdf: Buffer | null }>(`
    SELECT CASE WHEN j.kind = 'invoice' THEN i.pdf_data ELSE s.label_pdf END AS pdf
    FROM printstation_order_jobs j
    LEFT JOIN order_invoices i USING (shop_domain, order_id)
    LEFT JOIN postnl_shipments s USING (shop_domain, order_id)
    WHERE j.shop_domain = $1 AND j.claim_token = $2 AND j.status = 'claimed'
      AND (j.kind = 'invoice' OR (s.status = 'confirmed' AND NOT s.test_mode AND s.registration_status = 'verified' AND s.verification_blocked = false))
  `, [shop, token]);
  return row?.pdf ?? null;
}

export async function finishPrintstationOrder(shop: string, token: string, outcome: "submitted" | "opened" | "review") {
  await ensureSchema();
  await query(`UPDATE printstation_order_jobs SET status = $3, completed_at = now()
    WHERE shop_domain = $1 AND claim_token = $2 AND status = 'claimed'`, [shop, token, outcome]);
}
