import { query } from "../db";
import { PostnlSettings, getPostnlSettings } from "./settingsService";
import { decidePostnlShipmentPlan } from "./insurance";
import { requestPostnlLabel, PostnlApiError, PostnlShipmentRequest } from "./client";
import { getOrderForShipment, createFulfillment } from "../shopify/client";
import { rasterizeLabelPreview } from "./labelPreview";
import { automaticPostnlBlockReason, automaticPostnlRates } from "./autoEligibility";
import { verifyShipmentRegistration, RegistrationCheckResult } from "./verification";
import { buildShipmentProofEmail } from "./shipmentEmail";
import { createEmailProvider } from "../../services/notifications/emailProviderFactory";

/**
 * enabled        — the setting that would require this is on, but the order doesn't need it.
 * requested      — included in the PostNL request this time.
 * unconfirmed    — PostNL accepted the request (HTTP 200, no Errors) but its response contains
 *                   no field that actually confirms the service was applied — see the research
 *                   notes: a successful label is not proof. This is the default/common outcome.
 * confirmed      — a human has separately verified with PostNL (support ticket, portal, etc.)
 *                   that this specific shipment carries the service. Never set automatically.
 * refused        — PostNL's response explicitly rejected this service (an Error/Warning naming it).
 * blocked        — we never even asked, because a safety gate stopped the request first.
 * not_applicable — not required for this shipment at all.
 */
export type ServiceStatus = "not_applicable" | "enabled" | "requested" | "confirmed" | "unconfirmed" | "refused" | "blocked";

export interface ShipmentStatus {
  status: string;
  barcode: string | null;
  insuredValueCents: number | null;
  productValueCents: number | null;
  deliveryCodeRequested: boolean;
  deliveryCodeStatus: ServiceStatus;
  insuranceStatus: ServiceStatus;
  blockReason: string | null;
  errorMessage: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  testMode: boolean;
  orderName: string | null;
  httpStatus: number | null;
  apiVersion: string | null;
  endpointUsed: string | null;
  warnings: unknown;
  postnlErrors: unknown;
  sanitizedRequest: unknown;
  sanitizedResponse: unknown;
  registrationStatus: string;
  registrationCheckedAt: string | null;
  registrationDetails: unknown;
  verificationBlocked: boolean;
  productCode: string | null;
  createdAt: string;
}

interface ShipmentRow {
  status: string;
  barcode: string | null;
  insured_value_cents: number | null;
  product_value_cents: number | null;
  delivery_code_requested: boolean;
  delivery_code_status: string;
  insurance_status: string;
  block_reason: string | null;
  error_message: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  test_mode: boolean;
  order_name: string | null;
  updated_at: string;
  http_status: number | null;
  api_version: string | null;
  endpoint_used: string | null;
  warnings: unknown;
  postnl_errors: unknown;
  sanitized_request: unknown;
  sanitized_response: unknown;
  registration_status: string;
  registration_checked_at: string | null;
  registration_details: unknown;
  verification_blocked: boolean;
  product_code: string | null;
  created_at: string;
}

const SELECT_COLUMNS = `status, barcode, insured_value_cents, product_value_cents, delivery_code_requested,
  delivery_code_status, insurance_status, block_reason, error_message, tracking_number, tracking_url,
  test_mode, order_name, updated_at, http_status, api_version, endpoint_used, warnings, postnl_errors,
  sanitized_request, sanitized_response, registration_status, registration_checked_at, registration_details,
  verification_blocked, product_code, created_at`;

function toStatus(row: ShipmentRow): ShipmentStatus {
  return {
    status: row.status,
    barcode: row.barcode,
    insuredValueCents: row.insured_value_cents,
    productValueCents: row.product_value_cents,
    deliveryCodeRequested: row.delivery_code_requested,
    deliveryCodeStatus: row.delivery_code_status as ServiceStatus,
    insuranceStatus: row.insurance_status as ServiceStatus,
    blockReason: row.block_reason,
    errorMessage: row.error_message,
    trackingNumber: row.tracking_number,
    trackingUrl: row.tracking_url,
    testMode: row.test_mode,
    orderName: row.order_name,
    httpStatus: row.http_status,
    apiVersion: row.api_version,
    endpointUsed: row.endpoint_used,
    warnings: row.warnings,
    postnlErrors: row.postnl_errors,
    sanitizedRequest: row.sanitized_request,
    sanitizedResponse: row.sanitized_response,
    registrationStatus: row.registration_status,
    registrationCheckedAt: row.registration_checked_at,
    registrationDetails: row.registration_details,
    verificationBlocked: row.verification_blocked,
    productCode: row.product_code,
    createdAt: row.created_at,
  };
}

export async function getShipmentStatus(shop: string, orderId: string): Promise<ShipmentStatus | null> {
  const [row] = await query<ShipmentRow>(
    `SELECT ${SELECT_COLUMNS} FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2`,
    [shop, orderId]
  );
  return row ? toStatus(row) : null;
}

async function saveBlocked(
  shop: string, orderId: string, orderName: string | undefined, reason: string, testMode: boolean,
  deliveryCodeStatus: ServiceStatus = "blocked", insuranceStatus: ServiceStatus = "blocked"
) {
  await query(
    `INSERT INTO postnl_shipments (shop_domain, order_id, order_name, status, block_reason, test_mode, delivery_code_status, insurance_status)
     VALUES ($1, $2, $3, 'blocked', $4, $5, $6, $7)
     ON CONFLICT (shop_domain, order_id) DO UPDATE SET
       order_name = EXCLUDED.order_name, status = 'blocked', block_reason = EXCLUDED.block_reason,
       test_mode = EXCLUDED.test_mode, delivery_code_status = EXCLUDED.delivery_code_status,
       insurance_status = EXCLUDED.insurance_status, updated_at = now()
     WHERE postnl_shipments.status NOT IN ('confirmed', 'pending', 'submission_uncertain')`,
    [shop, orderId, orderName ?? null, reason, testMode, deliveryCodeStatus, insuranceStatus]
  );
}

function buildAddress(address: { name?: string; company?: string; address1?: string; address2?: string; zip?: string; city?: string; countryCode?: string }, type: "01" | "02" | "08") {
  const streetMatch = (address.address1 ?? "").match(/^(.*?)\s+(\d+[a-zA-Z]?(?:[-\s]\d+)?)\s*$/);
  return {
    AddressType: type,
    Name: address.name,
    CompanyName: address.company,
    Street: streetMatch ? streetMatch[1] : address.address1,
    HouseNr: streetMatch ? streetMatch[2] : undefined,
    Zipcode: (address.zip ?? "").replace(/\s+/g, ""),
    City: address.city,
    Countrycode: address.countryCode ?? "NL",
  };
}

/**
 * Strips anything PostNL-support-sharing shouldn't carry (the receiver's
 * name/e-mail/phone/street — PostNL support only needs the barcode, product
 * codes and service parameters to look up and confirm a shipment) while
 * keeping everything relevant to diagnosing whether delivery-code/insurance
 * were applied. The apikey header itself is never part of the request body,
 * so there's nothing to strip there.
 */
function sanitizeRequest(request: PostnlShipmentRequest): unknown {
  return {
    ...request,
    Addresses: request.Addresses.map(address => ({ ...address, Name: undefined, CompanyName: undefined, Street: undefined, HouseNr: undefined, Zipcode: undefined, City: address.AddressType === "02" ? address.City : "(verwijderd)" })),
    Contacts: request.Contacts?.map(contact => ({ ...contact, Email: contact.Email ? "(verwijderd)" : undefined, TelNr: contact.TelNr ? "(verwijderd)" : undefined, SMSNr: contact.SMSNr ? "(verwijderd)" : undefined })),
    CustomerOrderNumber: request.CustomerOrderNumber,
  };
}

function sanitizeResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const body = raw as { ResponseShipments?: Record<string, unknown>[] };
  if (!Array.isArray(body.ResponseShipments)) return raw;
  return {
    ...body,
    ResponseShipments: body.ResponseShipments.map(shipment => ({ ...shipment, Labels: shipment.Labels ? "(label PDF verwijderd uit technische details)" : undefined })),
  };
}

async function saveRegistrationResult(shop: string, orderId: string, result: RegistrationCheckResult) {
  await query(
    `UPDATE postnl_shipments SET registration_status = $1, registration_checked_at = $2, registration_details = $3,
       verification_blocked = $4 WHERE shop_domain = $5 AND order_id = $6`,
    [result.status, result.details.checkedAt, JSON.stringify(result.details), result.blocked, shop, orderId]
  );
}

/**
 * Manual recovery for a shipment that was genuinely submitted to PostNL
 * (confirm=true, a real cost already incurred) but whose response was never
 * received by us — e.g. the server process was killed (a deploy restart)
 * mid-request, after PostNL had already processed it. There is no reliable
 * way to look this up ourselves (PostNL's Shipping Status API only looks up
 * by barcode or by a "Reference" field we never set — see the 2026-12-20
 * incident notes), so this takes the barcode from wherever a human actually
 * found it (Twan's own "Mijn PostNL Zakelijk" account) and reconciles our
 * own record to match — never creates a second, duplicate shipment.
 *
 * Deliberately narrow: only acts on a row genuinely stuck in 'pending' (the
 * exact symptom of this failure mode) — refuses to touch anything already
 * confirmed/blocked/errored, so this can't be misused to silently overwrite
 * a shipment our own system already has a different, conflicting record of.
 */
export async function reconcileOrphanedPendingShipment(shop: string, orderId: string, barcode: string): Promise<ShipmentStatus> {
  const [row] = await query<ShipmentRow>(
    `SELECT ${SELECT_COLUMNS} FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2`,
    [shop, orderId]
  );
  if (!row || row.status !== "pending") {
    throw new Error(`Deze order staat niet (meer) op 'pending' (huidige status: ${row?.status ?? "onbekend"}) — reconciliation is alleen bedoeld voor een vastgelopen pending-zending.`);
  }

  const settings = await getPostnlSettings();
  // The orphaned row never reached the post-request UPDATE that normally
  // stores product_code = request.ProductCodeDelivery (see createShipmentForOrder
  // below), so it's reconstructed the same way that UPDATE would have chosen it:
  // settings.productCodeInsured whenever insurance applied, "3085" otherwise.
  // Falling back to a bare "3085" here would wrongly flag a genuine 3087
  // (insured + delivery code) shipment as a registration mismatch.
  const expectedProductCode = row.product_code ?? (row.insurance_status !== "not_applicable" ? settings.productCodeInsured : "3085");

  await query(
    `UPDATE postnl_shipments SET status = 'confirmed', barcode = $1, tracking_number = $1,
       tracking_url = $2, product_code = $3, error_message = NULL, block_reason = NULL, updated_at = now()
     WHERE shop_domain = $4 AND order_id = $5`,
    [barcode, `https://jouw.postnl.nl/track-and-trace/${barcode}-${settings.senderCountry}-NL`, expectedProductCode, shop, orderId]
  );

  const registration = await verifyShipmentRegistration({
    barcode,
    testMode: false,
    wasConfirmed: true,
    productCode: expectedProductCode,
    insuredValueCents: row.insurance_status === "not_applicable" ? null : row.insured_value_cents,
    deliveryCodeRequired: row.delivery_code_status !== "not_applicable",
    productOptionCharacteristic: settings.productOptionCharacteristic,
    productOptionOption: settings.productOptionOption,
  }).catch((err): RegistrationCheckResult => ({
    status: "check_failed",
    blocked: row.delivery_code_status !== "not_applicable" || row.insurance_status !== "not_applicable",
    details: { checkedAt: new Date().toISOString(), expected: { productCode: expectedProductCode, insuredValueCents: null, characteristic: null, option: null }, mismatches: [], error: err instanceof Error ? err.message : "Onbekende fout bij statuscontrole." },
  }));
  await saveRegistrationResult(shop, orderId, registration);

  const outcome = await attemptAutoFulfillment(shop, orderId);
  if (outcome.outcome === "error") console.error("[postnl-reconcile-fulfillment]", outcome.message);

  return (await getShipmentStatus(shop, orderId))!;
}

/**
 * For the rare case where a confirmed PostNL shipment's own label was lost
 * (e.g. reconcileOrphanedPendingShipment recovered the barcode/tracking from
 * a human reading PostNL's portal, but PostNL's API has no way to retrieve
 * the original label PDF afterwards — confirmed against PostNL's own API
 * docs: Labelling is POST-only, and the Shipping Status API carries no
 * label/document field). That barcode is still registered at PostNL but can
 * never physically be printed or handed over, so it will never be scanned —
 * it's archived here (never deleted, for a clean audit trail) and the row is
 * moved to a 'voided' status PostNL never uses, so createShipmentForOrder's
 * own idempotency guard (which only short-circuits on 'confirmed', 'pending',
 * 'submission_uncertain') treats this order as if no shipment existed yet and
 * submits a genuinely new, real shipment with a new label/barcode.
 */
export async function voidUnusableShipmentAndRecreate(shop: string, orderId: string, reason: string): Promise<ShipmentStatus> {
  const [row] = await query<ShipmentRow>(
    `SELECT ${SELECT_COLUMNS} FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2`,
    [shop, orderId]
  );
  if (!row) throw new Error("Geen bestaande PostNL-zending gevonden voor deze order.");
  if (row.status !== "confirmed") {
    throw new Error(`Deze order staat niet op 'confirmed' (huidige status: ${row.status}) — dit is alleen bedoeld voor een bevestigde zending waarvan het label onherstelbaar verloren is.`);
  }

  await query(
    `INSERT INTO postnl_shipment_voids (
       shop_domain, order_id, order_name, barcode, tracking_number, tracking_url, product_code,
       insured_value_cents, delivery_code_status, insurance_status, registration_status,
       registration_details, original_created_at, reason
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      shop, orderId, row.order_name, row.barcode, row.tracking_number, row.tracking_url, row.product_code,
      row.insured_value_cents, row.delivery_code_status, row.insurance_status, row.registration_status,
      JSON.stringify(row.registration_details), row.created_at, reason,
    ]
  );

  await query(
    `UPDATE postnl_shipments SET status = 'voided', error_message = $1, updated_at = now()
     WHERE shop_domain = $2 AND order_id = $3`,
    [reason, shop, orderId]
  );

  return createShipmentForOrder(shop, orderId);
}

/**
 * Reconciliation sweep for shipments stuck in 'pending' with no barcode —
 * the exact symptom of a server process being killed mid-request to PostNL
 * (see reconcileOrphanedPendingShipment's header comment). A 'pending' claim
 * is only meant to block a near-simultaneous second submission for a couple
 * of minutes (see createShipmentForOrder's own docstring) — one still stuck
 * well past that is never silently retried (that could create a SECOND
 * real, billed shipment if the first one actually succeeded at PostNL) and
 * never silently ignored either. It's moved to 'submission_uncertain' with
 * a clear, actionable message, the same status/message already used for an
 * ambiguous HTTP response in the catch branch below — surfaced in the
 * extension exactly like that existing case already is.
 */
export async function flagStalePendingPostnlShipments(shop: string): Promise<number> {
  const rows = await query<{ order_id: string }>(
    `UPDATE postnl_shipments SET status = 'submission_uncertain',
       error_message = 'Geen antwoord ontvangen van PostNL (bv. door een herstart tijdens de aanvraag). Controleer bij PostNL of de zending al is aangemaakt voordat een nieuw label wordt gemaakt.',
       updated_at = now()
     WHERE shop_domain = $1 AND status = 'pending' AND barcode IS NULL AND created_at < now() - interval '5 minutes'
     RETURNING order_id`,
    [shop]
  );
  return rows.length;
}

export type FulfillmentAttemptOutcome =
  | { outcome: "fulfilled"; fulfillmentId: string }
  | { outcome: "already_fulfilled" }
  | { outcome: "not_confirmed" }
  | { outcome: "not_verified" }
  | { outcome: "max_attempts" }
  | { outcome: "error"; message: string };

const MAX_FULFILLMENT_ATTEMPTS = 5;

/**
 * Automatically marks the Shopify order "Fulfilled" with PostNL as carrier
 * and the real tracking number/URL (via the existing createFulfillment()
 * GraphQL mutation — unchanged), but ONLY once BOTH of these hold:
 *   1. postnl_shipments.status = 'confirmed' — a real, non-sandbox
 *      shipment was actually submitted to PostNL with confirm=true.
 *   2. registration_status = 'verified' and NOT verification_blocked —
 *      PostNL's own, separate Shipping Status API independently confirms
 *      the barcode/product code/insured amount/delivery-code option all
 *      match what we asked for. A merely "requested" or "unconfirmed"
 *      service is never good enough to auto-fulfil.
 *
 * Gated on settings.fulfillmentMode === "automatic" (opt-in, see
 * settingsService.ts) — stays fully inert until that's deliberately turned
 * on, so shipping this code changes no live behaviour by itself.
 *
 * Idempotent and retry-safe: fulfillment_status is tracked independently
 * of postnl_shipments.status, so calling this repeatedly (from the cron
 * reconciliation job, or after a transient failure) never re-submits a
 * second PostNL shipment and never calls Shopify's fulfillmentCreate once
 * fulfillment_status is already 'fulfilled' — and createFulfillment()
 * itself only targets still-OPEN/IN_PROGRESS fulfillment orders, so even a
 * concurrent duplicate call can't double-fulfil the same order.
 */
export async function attemptAutoFulfillment(shop: string, orderId: string): Promise<FulfillmentAttemptOutcome> {
  const settings = await getPostnlSettings();
  if (settings.fulfillmentMode !== "automatic") return { outcome: "not_confirmed" };

  const [row] = await query<{
    status: string; barcode: string | null; tracking_url: string | null;
    registration_status: string; verification_blocked: boolean;
    fulfillment_status: string; fulfillment_attempts: number;
  }>(
    `SELECT status, barcode, tracking_url, registration_status, verification_blocked, fulfillment_status, fulfillment_attempts
     FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2`,
    [shop, orderId]
  );
  if (!row || row.status !== "confirmed" || !row.barcode) return { outcome: "not_confirmed" };
  if (row.fulfillment_status === "fulfilled") return { outcome: "already_fulfilled" };
  if (row.registration_status !== "verified" || row.verification_blocked) {
    await query(
      `UPDATE postnl_shipments SET fulfillment_status = 'pending_verification', updated_at = now()
       WHERE shop_domain = $1 AND order_id = $2 AND fulfillment_status != 'fulfilled'`,
      [shop, orderId]
    );
    return { outcome: "not_verified" };
  }
  if (row.fulfillment_status === "error" && row.fulfillment_attempts >= MAX_FULFILLMENT_ATTEMPTS) {
    return { outcome: "max_attempts" };
  }

  const trackingUrl = row.tracking_url ?? "";
  const fulfillment = await createFulfillment(orderId, row.barcode, trackingUrl, settings.notifyCustomer);
  if ("error" in fulfillment) {
    console.error("[postnl-fulfillment]", fulfillment.error);
    await query(
      `UPDATE postnl_shipments SET fulfillment_status = 'error', fulfillment_error = $1,
         fulfillment_attempts = fulfillment_attempts + 1, fulfillment_attempted_at = now(), updated_at = now()
       WHERE shop_domain = $2 AND order_id = $3`,
      [fulfillment.error.slice(0, 2000), shop, orderId]
    );
    return { outcome: "error", message: fulfillment.error };
  }

  await query(
    `UPDATE postnl_shipments SET fulfillment_status = 'fulfilled', fulfillment_id = $1, fulfillment_error = NULL,
       fulfillment_attempted_at = now(), fulfilled_at = now(), updated_at = now()
     WHERE shop_domain = $2 AND order_id = $3`,
    [fulfillment.id, shop, orderId]
  );
  return { outcome: "fulfilled", fulfillmentId: fulfillment.id };
}

/**
 * Independently re-checks (or checks for the first time) what PostNL's
 * Shipping Status API has on file for this order's current shipment,
 * without submitting anything new to PostNL. Used both right after a
 * fresh submission and by the extension's "Status controleren" button.
 */
export async function recheckShipmentRegistration(shop: string, orderId: string): Promise<ShipmentStatus> {
  const [row] = await query<ShipmentRow>(`SELECT ${SELECT_COLUMNS} FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2`, [shop, orderId]);
  if (!row?.barcode) return (await getShipmentStatus(shop, orderId))!;

  const settings = await getPostnlSettings();
  const result = await verifyShipmentRegistration({
    barcode: row.barcode,
    testMode: row.test_mode,
    wasConfirmed: row.status === "confirmed",
    productCode: row.product_code ?? "3085",
    insuredValueCents: row.insurance_status === "not_applicable" ? null : row.insured_value_cents,
    deliveryCodeRequired: row.delivery_code_status !== "not_applicable",
    productOptionCharacteristic: settings.productOptionCharacteristic,
    productOptionOption: settings.productOptionOption,
  });
  await saveRegistrationResult(shop, orderId, result);
  return (await getShipmentStatus(shop, orderId))!;
}

/**
 * Creates (or returns the existing) PostNL shipment for an order.
 *
 * Idempotency: a `confirmed` shipment is never re-submitted — re-calling
 * this just returns its existing status. A `pending` claim younger than 2
 * minutes also short-circuits (covers double-click / near-simultaneous
 * requests) rather than racing a second PostNL submission while the first
 * one's result is still unknown.
 *
 * Safety gate: a shipment that needs a delivery code or insurance but can't
 * get one is never silently downgraded to a plain shipment — it's written
 * as `blocked` with a human-readable reason instead. Submitting to
 * PostNL's PRODUCTION endpoint with confirm=true (an actual, billable
 * shipment) only happens when POSTNL_PRODUCTION_RIGHTS_CONFIRMED=true is
 * set — until Twan/PostNL have confirmed the contract terms, every other
 * part of this feature works against the SANDBOX only, with a separate
 * sandbox API key, never the production host or key.
 *
 * Confirmation honesty: a successful PostNL response (HTTP 200, no Errors)
 * is recorded as "requested" for delivery-code and insurance, and stays
 * "requested" — never "confirmed" — until PostNL explicitly confirms it.
 * PostNL's label response contains no field that actually proves either
 * service was applied (verified empirically: the same visible label
 * markings appear with or without the delivery-code ProductOptions, and a
 * missing insurance Amount alongside those ProductOptions is rejected with
 * PostNL error 13802 "The parent shipment requires an insurance amount" —
 * real server-side validation of the parameter, but still not proof the
 * service itself was applied to this specific shipment). Only a deliberate,
 * separate confirmation (e.g. after PostNL support verifies a specific
 * barcode) should ever move a shipment to "confirmed", and this code never
 * does that on its own.
 */
export async function createShipmentForOrder(shop: string, orderId: string, automatic?: { testMode: boolean }): Promise<ShipmentStatus> {
  const [existing] = await query<ShipmentRow>(
    `SELECT ${SELECT_COLUMNS} FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2`,
    [shop, orderId]
  );
  if (existing && ["confirmed", "pending", "submission_uncertain"].includes(existing.status)) return toStatus(existing);

  const settings = await getPostnlSettings();
  const order = await getOrderForShipment(orderId);
  if (!order) {
    await saveBlocked(shop, orderId, undefined, "Deze bestelling kon niet bij Shopify worden opgehaald.", settings.testMode);
    return (await getShipmentStatus(shop, orderId))!;
  }

  if (automatic) {
    const reason = automatic.testMode !== settings.testMode
      ? "De PostNL-modus is gewijzigd sinds deze bestelling in de wachtrij kwam. Controleer de zending handmatig."
      : automaticPostnlBlockReason(order, automaticPostnlRates());
    if (reason) {
      await saveBlocked(shop, orderId, order.name, reason, settings.testMode);
      return (await getShipmentStatus(shop, orderId))!;
    }
  }

  const sender = {
    name: settings.senderName ?? undefined,
    company: settings.senderCompany ?? undefined,
    address1: settings.senderStreet && settings.senderHousenr ? `${settings.senderStreet} ${settings.senderHousenr}${settings.senderHousenrExt ?? ""}` : undefined,
    zip: settings.senderZipcode ?? undefined,
    city: settings.senderCity ?? undefined,
    countryCode: settings.senderCountry,
  };
  const receiver = order.shippingAddress;

  const seller = [settings.customerNumber, settings.customerCode, settings.locationCode, sender.name, sender.address1, sender.zip, sender.city];
  if (!seller.every(value => value?.trim())) {
    await saveBlocked(shop, orderId, order.name, "PostNL-instellingen (klantnummer/klantcode/locatiecode of afzendergegevens) zijn nog niet volledig ingevuld.", settings.testMode);
    return (await getShipmentStatus(shop, orderId))!;
  }
  if (!receiver?.name || !receiver.address1 || !receiver.zip || !receiver.city || !receiver.country) {
    await saveBlocked(shop, orderId, order.name, "Het verzendadres van de bestelling is onvolledig.", settings.testMode);
    return (await getShipmentStatus(shop, orderId))!;
  }
  const contactEmail = order.email;
  const contactPhone = receiver.phone || order.phone;
  if (!contactEmail && !contactPhone) {
    await saveBlocked(shop, orderId, order.name, "Er is geen e-mailadres of telefoonnummer bekend voor de ontvangstcode.", settings.testMode);
    return (await getShipmentStatus(shop, orderId))!;
  }

  const decimal = /^\d+(?:\.\d{1,2})?$/;
  if (order.lineItems.some(item => !decimal.test(item.price)) || order.lineItems.some(item => item.giftCard)) {
    await saveBlocked(shop, orderId, order.name, "Deze bestelling bevat een cadeaubon of een ongeldig bedrag en moet handmatig worden verzonden.", settings.testMode);
    return (await getShipmentStatus(shop, orderId))!;
  }
  const orderValueCents = automatic ? Math.round(Number(order.subtotal) * 100)
    : order.lineItems.reduce((sum, item) => sum + Math.round(Number(item.price) * 100) * item.quantity, 0);
  const decision = decidePostnlShipmentPlan(settings, orderValueCents, receiver.countryCode);
  if (decision.blocked) {
    await saveBlocked(shop, orderId, order.name, decision.blockReason ?? "Onbekende blokkade.", settings.testMode);
    return (await getShipmentStatus(shop, orderId))!;
  }

  // Never fall back to an unprotected shipment: if a delivery code is
  // required but the account/contract rights to request one aren't
  // confirmed yet in production, block rather than ship without it.
  const needsProductionConfirmation = !settings.testMode && (decision.deliveryCodeRequired || decision.insured);
  if (needsProductionConfirmation && process.env.POSTNL_PRODUCTION_RIGHTS_CONFIRMED !== "true") {
    await saveBlocked(
      shop, orderId, order.name,
      "Productieaanmeldingen zijn geblokkeerd totdat PostNL de contractvoorwaarden voor ontvangstcode en verzekerde zendingen heeft bevestigd (zet POSTNL_PRODUCTION_RIGHTS_CONFIRMED=true na bevestiging).",
      settings.testMode,
      decision.deliveryCodeRequired ? "blocked" : "not_applicable",
      decision.insured ? "blocked" : "not_applicable"
    );
    return (await getShipmentStatus(shop, orderId))!;
  }

  const initialDeliveryCodeStatus: ServiceStatus = decision.deliveryCodeRequired ? "enabled" : "not_applicable";
  const initialInsuranceStatus: ServiceStatus = decision.insured ? "enabled" : "not_applicable";

  // Claim the row before calling PostNL so a near-simultaneous second
  // click can't also submit while this one's result is still unknown.
  const [claim] = await query(
    `INSERT INTO postnl_shipments (shop_domain, order_id, order_name, insured_value_cents, product_value_cents, delivery_code_requested, status, test_mode, delivery_code_status, insurance_status)
     VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9)
     ON CONFLICT (shop_domain, order_id) DO UPDATE SET
       order_name = EXCLUDED.order_name, insured_value_cents = EXCLUDED.insured_value_cents,
       product_value_cents = EXCLUDED.product_value_cents,
       delivery_code_requested = EXCLUDED.delivery_code_requested, status = 'pending',
       block_reason = NULL, error_message = NULL, test_mode = EXCLUDED.test_mode,
       delivery_code_status = EXCLUDED.delivery_code_status, insurance_status = EXCLUDED.insurance_status,
       updated_at = now()
     WHERE postnl_shipments.status NOT IN ('confirmed', 'pending', 'submission_uncertain')
     RETURNING order_id`,
    [
      shop, orderId, order.name,
      decision.insured ? Math.round(Number(decision.insuredValueEur) * 100) : null,
      orderValueCents, decision.deliveryCodeRequired, settings.testMode,
      initialDeliveryCodeStatus, initialInsuranceStatus,
    ]
  );

  if (!claim) return (await getShipmentStatus(shop, orderId))!;

  // Characteristic 004/Option 020 is the "ontvangstcode" (Delivery Code)
  // ProductOption. Originally NL-only, since PostNL did not offer Delivery
  // Code for Belgium when this was built — confirmed (PostNL's own
  // changelog + a December-2026 sandbox re-test, see decidePostnlShipmentPlan
  // in insurance.ts) that PostNL extended the service to NL → BE as planned,
  // so BE now follows the exact same rule as NL's own pre-existing behaviour
  // (send it whenever insured OR deliveryCodeRequired, not just the latter).
  // Still never sent for any other destination.
  const DELIVERY_CODE_COUNTRIES = ["NL", "BE"];
  const productOptions = DELIVERY_CODE_COUNTRIES.includes(receiver.countryCode ?? "") && (decision.insured || decision.deliveryCodeRequired)
    ? [{ Characteristic: settings.productOptionCharacteristic, Option: settings.productOptionOption }]
    : undefined;

  const request: PostnlShipmentRequest = {
    Addresses: [
      buildAddress(sender, "02"),
      buildAddress({ name: receiver.name, company: receiver.company, address1: receiver.address1, zip: receiver.zip, city: receiver.city, countryCode: receiver.countryCode }, "01"),
    ],
    Contacts: [{ ContactType: "01", Email: contactEmail, TelNr: contactPhone }],
    Amounts: decision.insured && decision.insuredValueEur ? [{ AmountType: "02", Currency: order.currency || "EUR", Value: decision.insuredValueEur }] : undefined,
    ProductOptions: productOptions,
    ProductCodeDelivery: decision.productCode!,
    CodingText: settings.labelDescriptionTemplate.replace("{order_number}", order.name),
    CustomerOrderNumber: order.name,
  };

  // In test mode every shipment goes to the SANDBOX host with the sandbox
  // key only — confirm is always false there (a label preview, never a
  // real/billed shipment, regardless of whether PostNL's sandbox happens to
  // also accept confirm=true). In production, this only runs once the
  // rights-confirmation gate above has already passed, and confirm=true
  // there is the one case that creates a real, billable shipment.
  const confirm = !settings.testMode;

  try {
    const result = await requestPostnlLabel(request, {
      testMode: settings.testMode,
      customerNumber: settings.customerNumber!,
      customerCode: settings.customerCode!,
      locationCode: settings.locationCode!,
      customerEmail: settings.customerEmail ?? undefined,
      confirm,
    });

    // PostNL's response gives no field confirming a requested service was
    // actually applied — only that the request succeeded. So "requested"
    // services stay "requested", never "confirmed", purely from this.
    const deliveryCodeStatus: ServiceStatus = decision.deliveryCodeRequired ? "requested" : "not_applicable";
    const insuranceStatus: ServiceStatus = decision.insured ? "requested" : "not_applicable";

    const previewPng = await rasterizeLabelPreview(Buffer.from(result.labelPdfBase64, "base64")).catch(() => null);

    await query(
      `UPDATE postnl_shipments SET
         status = $1, barcode = $2, product_code = $3, label_pdf = $4, label_format = $5,
         tracking_number = $6, tracking_url = $7, error_message = NULL, block_reason = NULL,
         delivery_code_status = $8, insurance_status = $9, http_status = $10, api_version = $11,
         endpoint_used = $12, warnings = $13, postnl_errors = '[]'::jsonb,
         sanitized_request = $14, sanitized_response = $15, preview_png = $16, verification_blocked = ($1 = 'confirmed'), updated_at = now()
       WHERE shop_domain = $17 AND order_id = $18`,
      [
        confirm ? "confirmed" : "preview",
        result.barcode,
        request.ProductCodeDelivery,
        Buffer.from(result.labelPdfBase64, "base64"),
        settings.labelFormat,
        confirm ? result.barcode : null,
        confirm ? `https://jouw.postnl.nl/track-and-trace/${result.barcode}-${settings.senderCountry}-${receiver.country}` : null,
        deliveryCodeStatus, insuranceStatus, result.httpStatus, result.apiVersion, result.endpoint,
        JSON.stringify(result.warnings), JSON.stringify(sanitizeRequest(request)), JSON.stringify(sanitizeResponse(result.raw)),
        previewPng,
        shop, orderId,
      ]
    );

    // Our own proof-of-shipment e-mail to the account holder (Twan) — see
    // lib/postnl/shipmentEmail.ts's header comment for why this exists
    // instead of relying on PostNL to send one itself. Only for a real,
    // confirmed shipment (never a sandbox/test-mode preview), and never
    // awaited/blocking: a failed send here must not stop the label from
    // being released to the order.
    if (confirm && settings.customerEmail) {
      const trackingUrl = `https://jouw.postnl.nl/track-and-trace/${result.barcode}-${settings.senderCountry}-${receiver.country}`;
      const { html, text } = buildShipmentProofEmail({
        orderName: order.name,
        barcode: result.barcode,
        trackingUrl,
        productCode: request.ProductCodeDelivery,
      });
      createEmailProvider()
        .send({
          to: settings.customerEmail,
          subject: `PostNL verzendbewijs — ${order.name}`,
          html,
          text,
          attachments: [{ filename: `${result.barcode}.pdf`, content: Buffer.from(result.labelPdfBase64, "base64") }],
          idempotencyKey: `postnl-proof/${shop}/${orderId}/${result.barcode}`,
        })
        .catch((err) => console.error("[postnl-proof-email]", err instanceof Error ? err.message : err));
    }

    // Independent verification via PostNL's separate Shipping Status API —
    // never trust our own submission as proof. For a sandbox preview
    // (confirm=false) this correctly comes back "preview_not_registered"
    // (PostNL never registers a label preview); for a confirmed shipment,
    // a mismatch or "not found" here sets verification_blocked, which the
    // API layer uses to withhold the label from release.
    const runVerification = () => verifyShipmentRegistration({
      barcode: result.barcode,
      testMode: settings.testMode,
      wasConfirmed: confirm,
      productCode: request.ProductCodeDelivery,
      insuredValueCents: decision.insured ? Math.round(Number(decision.insuredValueEur) * 100) : null,
      deliveryCodeRequired: decision.deliveryCodeRequired,
      productOptionCharacteristic: settings.productOptionCharacteristic,
      productOptionOption: settings.productOptionOption,
    }).catch((err): RegistrationCheckResult => ({
      status: "check_failed",
      blocked: decision.deliveryCodeRequired || decision.insured,
      details: { checkedAt: new Date().toISOString(), expected: { productCode: request.ProductCodeDelivery, insuredValueCents: null, characteristic: null, option: null }, mismatches: [], error: err instanceof Error ? err.message : "Onbekende fout bij statuscontrole." },
    }));

    let registration = await runVerification();
    // PostNL's PRODUCTION Shipping Status system has a short indexing
    // delay after a confirm=true submission — empirically confirmed: an
    // immediate check came back "not found" for a real shipment that was
    // present and fully correct (barcode, insured amount, ProductOptions)
    // moments later. The sandbox mock has no such delay, so this retry
    // only applies to a real confirmed (production) submission, and only
    // when the first check found nothing at all — never for an actual
    // mismatch, which is a real problem worth surfacing immediately.
    if (confirm && registration.status === "not_found") {
      for (const delayMs of [3000, 5000, 7000]) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
        registration = await runVerification();
        if (registration.status !== "not_found") break;
      }
    }
    await saveRegistrationResult(shop, orderId, registration);

    // Automatic Shopify fulfilment — see attemptAutoFulfillment()'s own
    // header comment for the exact gating (fulfillmentMode === "automatic",
    // registration_status === "verified", not blocked). Stays a no-op
    // (manual fulfilment, as before) until that setting is deliberately
    // turned on. Never for a sandbox/preview shipment (confirm is always
    // false there, and attemptAutoFulfillment also requires status =
    // 'confirmed'). If verification hasn't settled yet, this marks the row
    // 'pending_verification' instead — the cron reconciliation job
    // (lib/postnl/autoQueue.ts) retries it once verification resolves.
    if (confirm) {
      const fulfillOutcome = await attemptAutoFulfillment(shop, orderId);
      if (fulfillOutcome.outcome === "error") {
        console.error("[postnl-fulfillment]", fulfillOutcome.message);
      }
    }

    return (await getShipmentStatus(shop, orderId))!;
  } catch (err) {
    const httpStatus = err instanceof PostnlApiError ? err.status : null;
    const errorsBody = err instanceof PostnlApiError ? (err.body as { Errors?: unknown })?.Errors ?? err.body : null;
    const message = err instanceof PostnlApiError
      ? `${err.message} ${JSON.stringify(err.body).slice(0, 500)}`
      : err instanceof Error ? err.message : "Onbekende fout bij PostNL.";
    console.error("[postnl-shipment]", message);

    // An explicit rejection of the service (as opposed to a generic
    // request-level error) is recorded as "refused" rather than "blocked"
    // or left at "enabled" — this only fires for actual PostNL error
    // responses, never assumed.
    const deliveryCodeStatus: ServiceStatus = decision.deliveryCodeRequired ? "refused" : "not_applicable";
    const insuranceStatus: ServiceStatus = decision.insured ? "refused" : "not_applicable";

    const unknownRegistration = confirm && ![400, 401, 403, 422].includes(httpStatus ?? 0);
    await query(
      `UPDATE postnl_shipments SET status = $9, error_message = $1, http_status = $2,
         postnl_errors = $3, sanitized_request = $4, delivery_code_status = $5, insurance_status = $6,
         updated_at = now()
       WHERE shop_domain = $7 AND order_id = $8 AND status = 'pending'`,
      [unknownRegistration ? "Controleer de aanmelding bij PostNL voordat een nieuw label wordt gemaakt." : message.slice(0, 2000),
       httpStatus, JSON.stringify(errorsBody), JSON.stringify(sanitizeRequest(request)), deliveryCodeStatus, insuranceStatus, shop, orderId,
       unknownRegistration ? "submission_uncertain" : "error"]
    );
    return (await getShipmentStatus(shop, orderId))!;
  }
}

export async function getShipmentLabelPdf(shop: string, orderId: string): Promise<Buffer | null> {
  const [row] = await query<{ label_pdf: Buffer | null }>(
    "SELECT label_pdf FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2", [shop, orderId]
  );
  return row?.label_pdf ?? null;
}

export async function getShipmentLabelPreview(shop: string, orderId: string): Promise<Buffer | null> {
  const [row] = await query<{ preview_png: Buffer | null }>(
    "SELECT preview_png FROM postnl_shipments WHERE shop_domain = $1 AND order_id = $2", [shop, orderId]
  );
  return row?.preview_png ?? null;
}

export type { PostnlSettings };
