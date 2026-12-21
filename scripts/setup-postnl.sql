CREATE TABLE IF NOT EXISTS postnl_settings (
  id serial PRIMARY KEY,
  customer_number text,
  customer_code text,
  location_code text,
  sender_name text,
  sender_company text,
  sender_street text,
  sender_housenr text,
  sender_housenr_ext text,
  sender_zipcode text,
  sender_city text,
  sender_country text NOT NULL DEFAULT 'NL',
  return_street text,
  return_housenr text,
  return_zipcode text,
  return_city text,
  return_country text NOT NULL DEFAULT 'NL',
  label_format text NOT NULL DEFAULT 'A6',
  label_description_template text NOT NULL DEFAULT '{order_number} - bestelling',
  -- Insurance: round the insurable product value up to this step, capped at
  -- the max. Both configurable here because PostNL does not publish one
  -- universal staffel — the real ceiling/step depends on Twan's own
  -- contract, so this must be tunable without a code change.
  insurance_enabled boolean NOT NULL DEFAULT true,
  insurance_step_cents integer NOT NULL DEFAULT 25000,
  insurance_max_cents integer NOT NULL DEFAULT 500000,
  -- Delivery code (ontvangstcode): required above this product value.
  delivery_code_enabled boolean NOT NULL DEFAULT true,
  delivery_code_min_value_cents integer NOT NULL DEFAULT 25000,
  -- Product code + options used for an insured + delivery-code shipment.
  -- 3087/004+020 is the best-documented combination found during research
  -- (confirmed to be accepted without validation error against the real
  -- PostNL production API in a confirm=false test) — kept configurable so
  -- it can be corrected the moment PostNL/the account manager confirms the
  -- definitive combination, without a code deploy.
  product_code_insured text NOT NULL DEFAULT '3087',
  product_option_characteristic text NOT NULL DEFAULT '004',
  product_option_option text NOT NULL DEFAULT '020',
  -- PostNL's product code for a Netherlands->Belgium shipment. Left NULL
  -- until confirmed with PostNL — no shipment code ever invents a value
  -- here; see decidePostnlShipmentPlan() in lib/postnl/insurance.ts.
  product_code_belgium text,
  fulfillment_mode text NOT NULL DEFAULT 'manual', -- manual|automatic
  notify_customer boolean NOT NULL DEFAULT false,
  -- Safety gate: while true, every shipment is built and validated but never
  -- sent to PostNL with confirm=true — it's held as 'blocked' until someone
  -- flips this off deliberately, once the delivery-code behaviour has been
  -- manually verified on real test labels.
  test_mode boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS postnl_shipments (
  shop_domain text NOT NULL,
  order_id text NOT NULL,
  order_name text,
  barcode text,
  product_code text,
  insured_value_cents integer,
  delivery_code_requested boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft', -- draft|blocked|confirmed|error
  block_reason text,
  error_message text,
  label_pdf bytea,
  label_format text,
  tracking_number text,
  tracking_url text,
  test_mode boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_domain, order_id)
);

-- Added for richer status tracking (delivery-code/insurance confirmation
-- state is never implied by a mere HTTP 200 — see postnl_shipments comments
-- below) and for the technical-verification panel shown in the extension.
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS product_value_cents integer;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS delivery_code_status text NOT NULL DEFAULT 'not_applicable';
-- delivery_code_status: not_applicable | enabled | requested | confirmed | unconfirmed | refused | blocked
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS insurance_status text NOT NULL DEFAULT 'not_applicable';
-- insurance_status: not_applicable | enabled | requested | confirmed | unconfirmed | refused | blocked
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS http_status integer;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS api_version text;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS endpoint_used text;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS warnings jsonb;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS postnl_errors jsonb;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS sanitized_request jsonb;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS sanitized_response jsonb;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS preview_png bytea;

-- Independent verification via PostNL's own Shipping Status API
-- (GET /shipment/v2/status/barcode/{barcode}) — a second, separate PostNL
-- system that echoes back what it actually has on file for a barcode,
-- not just what our own request claimed. See lib/postnl/verification.ts.
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS registration_status text NOT NULL DEFAULT 'not_checked';
-- registration_status: not_checked|preview_not_registered|verified|mismatch|not_found|check_failed
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS registration_checked_at timestamptz;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS registration_details jsonb;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS verification_blocked boolean NOT NULL DEFAULT false;

ALTER TABLE postnl_sandbox_tests ADD COLUMN IF NOT EXISTS registration_status text NOT NULL DEFAULT 'not_checked';
ALTER TABLE postnl_sandbox_tests ADD COLUMN IF NOT EXISTS registration_checked_at timestamptz;
ALTER TABLE postnl_sandbox_tests ADD COLUMN IF NOT EXISTS registration_details jsonb;
ALTER TABLE postnl_sandbox_tests ADD COLUMN IF NOT EXISTS verification_blocked boolean NOT NULL DEFAULT false;

-- Automatic Shopify fulfilment (PostNL as carrier + tracking) once a real
-- shipment is confirmed AND independently verified — see
-- lib/postnl/shipment.ts and lib/postnl/autoQueue.ts. Tracked separately
-- from postnl_shipments.status so a fulfilment failure/retry never
-- re-triggers a new PostNL shipment submission.
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS fulfillment_status text NOT NULL DEFAULT 'none';
-- fulfillment_status: none | pending_verification | fulfilled | error
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS fulfillment_id text;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS fulfillment_error text;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS fulfillment_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS fulfillment_attempted_at timestamptz;
ALTER TABLE postnl_shipments ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz;

-- Belgium support: PostNL's product code for a Netherlands->Belgium
-- shipment, left NULL until confirmed with PostNL — see
-- decidePostnlShipmentPlan() in lib/postnl/insurance.ts.
ALTER TABLE postnl_settings ADD COLUMN IF NOT EXISTS product_code_belgium text;
