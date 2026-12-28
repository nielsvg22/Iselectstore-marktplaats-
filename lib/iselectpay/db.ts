/**
 * iSelectPay TEST-omgeving — eigen, geïsoleerde Postgres-pool.
 *
 * Bewust NIET lib/db.ts hergebruikt: die pool is verbonden aan de
 * PRODUCTIE-database via process.env.DATABASE_URL. Deze module leest
 * uitsluitend ISELECTPAY_TEST_DATABASE_URL, dat wijst naar de losse Neon
 * database-branch "iselectpay-test" — een volledig geïsoleerde kopie,
 * nooit de live database zelf.
 */
import { Pool, PoolClient } from "pg";
import { assertTestModeEnabled } from "./guard";

let pool: Pool | null = null;

function getIselectPayPool(): Pool {
  assertTestModeEnabled();
  if (!pool) {
    const connectionString = process.env.ISELECTPAY_TEST_DATABASE_URL;
    if (!connectionString) {
      throw new Error("iSelectPay: ISELECTPAY_TEST_DATABASE_URL is niet ingesteld.");
    }
    pool = new Pool({ connectionString });
  }
  return pool;
}

export async function iselectPayQuery<T = unknown>(sql: string, params: unknown[] = []): Promise<T[]> {
  const client = await getIselectPayPool().connect();
  try {
    const result = await client.query(sql, params);
    return result.rows as T[];
  } finally {
    client.release();
  }
}

let schema: Promise<unknown> | undefined;

/** Idempotente schema-aanmaak, zelfde patroon als lib/printMobile/production.ts (advisory lock + CREATE TABLE IF NOT EXISTS, geen aparte migratietool in dit project). */
export function ensureIselectPaySchema(): Promise<unknown> {
  schema ??= (async () => {
    assertTestModeEnabled();
    const client = await getIselectPayPool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(817332041)");
      await client.query(`
        CREATE TABLE IF NOT EXISTS iselectpay_payment_request (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          shop_domain text NOT NULL,
          order_id text NOT NULL,
          order_name text NOT NULL,
          amount_cents integer NOT NULL CHECK (amount_cents > 0),
          currency_code text NOT NULL DEFAULT 'EUR',
          payment_reference text NOT NULL UNIQUE,
          beneficiary_name text NOT NULL,
          beneficiary_iban text NOT NULL,
          status text NOT NULL DEFAULT 'open'
            CHECK (status IN ('open','pending','paid','underpaid','overpaid','failed','expired','cancelled','duplicate')),
          received_amount_cents integer,
          mock_scenario text,
          customer_email text,
          expires_at timestamptz NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          paid_at timestamptz,
          idempotency_key text NOT NULL UNIQUE,
          mollie_payment_id text,
          mollie_checkout_url text,
          UNIQUE (shop_domain, order_id)
        );

        CREATE TABLE IF NOT EXISTS iselectpay_audit_log (
          id bigserial PRIMARY KEY,
          payment_request_id uuid REFERENCES iselectpay_payment_request(id) ON DELETE CASCADE,
          shop_domain text NOT NULL,
          action text NOT NULL,
          result text NOT NULL CHECK (result IN ('ok','error','info')),
          message text,
          created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS iselectpay_refund (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          payment_request_id uuid NOT NULL REFERENCES iselectpay_payment_request(id) ON DELETE CASCADE,
          amount_cents integer NOT NULL CHECK (amount_cents > 0),
          reason text,
          status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','completed','failed')),
          created_at timestamptz NOT NULL DEFAULT now()
        );

        ALTER TABLE iselectpay_payment_request ADD COLUMN IF NOT EXISTS mollie_payment_id text;
        ALTER TABLE iselectpay_payment_request ADD COLUMN IF NOT EXISTS mollie_checkout_url text;

        CREATE TABLE IF NOT EXISTS iselectpay_mock_shipment (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          payment_request_id uuid NOT NULL UNIQUE REFERENCES iselectpay_payment_request(id) ON DELETE CASCADE,
          shop_domain text NOT NULL,
          order_id text NOT NULL,
          mock_tracking_code text NOT NULL,
          status text NOT NULL DEFAULT 'ready_for_label' CHECK (status IN ('ready_for_label','label_created')),
          created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE INDEX IF NOT EXISTS iselectpay_payment_request_status_idx ON iselectpay_payment_request (status);
        CREATE INDEX IF NOT EXISTS iselectpay_audit_log_payment_request_idx ON iselectpay_audit_log (payment_request_id);
      `);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  })().catch((error) => {
    schema = undefined;
    throw error;
  });
  return schema;
}

/**
 * Draait `fn` binnen één Postgres-transactie met een eigen client (niet de
 * gedeelde pool-query-helper) zodat de aanroeper expliciet rijen kan locken
 * (SELECT ... FOR UPDATE) — dit is de idempotentie-/dubbele-verwerking-
 * bescherming uit sectie 9 van de opdracht: twee gelijktijdige pogingen om
 * dezelfde betaling te verwerken wachten op elkaar via de rijlock in plaats
 * van allebei de Shopify-mutatie uit te voeren.
 */
export async function withIselectPayTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  assertTestModeEnabled();
  await ensureIselectPaySchema();
  const client = await getIselectPayPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function logIselectPayAudit(entry: {
  paymentRequestId?: string | null;
  shopDomain: string;
  action: string;
  result: "ok" | "error" | "info";
  message?: string;
}): Promise<void> {
  await ensureIselectPaySchema();
  await iselectPayQuery(
    `INSERT INTO iselectpay_audit_log (payment_request_id, shop_domain, action, result, message) VALUES ($1,$2,$3,$4,$5)`,
    [entry.paymentRequestId ?? null, entry.shopDomain, entry.action, entry.result, entry.message ?? null]
  );
}
