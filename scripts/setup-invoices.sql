CREATE TABLE IF NOT EXISTS order_invoices (
  shop_domain text NOT NULL,
  order_id text NOT NULL,
  invoice_number text NOT NULL,
  email text NOT NULL,
  pdf_data bytea NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(),
  first_attempt_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  PRIMARY KEY (shop_domain, order_id),
  UNIQUE (shop_domain, invoice_number)
);
CREATE INDEX IF NOT EXISTS order_invoices_pending_idx
  ON order_invoices (next_attempt_at) WHERE status = 'pending';

ALTER TABLE order_invoices ADD COLUMN IF NOT EXISTS delivery_revision integer NOT NULL DEFAULT 0;
ALTER TABLE order_invoices ADD COLUMN IF NOT EXISTS preview_png bytea;
ALTER TABLE order_invoices ADD COLUMN IF NOT EXISTS order_name text;
ALTER TABLE order_invoices ADD COLUMN IF NOT EXISTS buyer_name text;

ALTER TABLE order_invoices ADD COLUMN IF NOT EXISTS delivery_authorized boolean NOT NULL DEFAULT false;
