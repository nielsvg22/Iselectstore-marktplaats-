import { query } from "../db";
import { PostnlSettings, getPostnlSettings } from "./settingsService";
import { decideInsurance } from "./insurance";
import { requestPostnlLabel, PostnlApiError, PostnlShipmentRequest } from "./client";
import { getOrderForShipment, createFulfillment } from "../shopify/client";
import { rasterizeLabelPreview } from "./labelPreview";
import { automaticPostnlBlockReason, automaticPostnlRates } from "./autoEligibility";
import { verifyShipmentRegistration, RegistrationCheckResult } from "./verification";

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
  const decision = decideInsurance(settings, orderValueCents);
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

  const productOptions = decision.insured || decision.deliveryCodeRequired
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
    ProductCodeDelivery: decision.insured ? settings.productCodeInsured : "3085",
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

    if (confirm && (automatic || settings.fulfillmentMode === "manual")) {
      // Manual fulfilment stays the default — the label/barcode is written
      // back, but Shopify's own fulfillment is left to staff to mark, not
      // created automatically here. A sandbox/preview shipment never
      // reaches this branch at all (confirm is always false there).
    } else if (confirm) {
      const trackingUrl = `https://jouw.postnl.nl/track-and-trace/${result.barcode}-${settings.senderCountry}-${receiver.country}`;
      const fulfillment = await createFulfillment(orderId, result.barcode, trackingUrl, settings.notifyCustomer);
      if ("error" in fulfillment) {
        console.error("[postnl-fulfillment]", fulfillment.error);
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
