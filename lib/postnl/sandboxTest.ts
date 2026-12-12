import { query } from "../db";
import { getPostnlSettings } from "./settingsService";
import { decideInsurance } from "./insurance";
import { requestPostnlLabel, PostnlApiError, PostnlShipmentRequest } from "./client";
import { rasterizeLabelPreview } from "./labelPreview";
import type { ServiceStatus } from "./shipment";
import { verifyShipmentRegistration, RegistrationCheckResult } from "./verification";

// Entirely fictitious receiver, used for every sandbox test regardless of
// the real order — a simulated product value must never carry a real
// customer's name/address/e-mail/phone into a test request. Matches the
// address used during this feature's own development testing.
const FICTIONAL_RECEIVER = {
  name: "Jan Jansen",
  address1: "Hoofdstraat 12",
  zip: "6685AS",
  city: "Haalderen",
  countryCode: "NL",
  email: "sandboxtest@iselectstore.test",
  phone: "0612345678",
};

export interface SandboxTestResult {
  id: number;
  status: string;
  simulatedValueCents: number;
  insuredValueCents: number | null;
  deliveryCodeRequested: boolean;
  deliveryCodeStatus: ServiceStatus;
  insuranceStatus: ServiceStatus;
  barcode: string | null;
  blockReason: string | null;
  errorMessage: string | null;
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
  createdAt: string;
}

interface Row {
  id: number;
  status: string;
  simulated_value_cents: number;
  insured_value_cents: number | null;
  delivery_code_requested: boolean;
  delivery_code_status: string;
  insurance_status: string;
  barcode: string | null;
  block_reason: string | null;
  error_message: string | null;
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

const COLUMNS = `id, status, simulated_value_cents, insured_value_cents, delivery_code_requested,
  delivery_code_status, insurance_status, barcode, block_reason, error_message, http_status,
  api_version, endpoint_used, warnings, postnl_errors, sanitized_request, sanitized_response,
  registration_status, registration_checked_at, registration_details, verification_blocked, product_code, created_at`;

function toResult(row: Row): SandboxTestResult {
  return {
    id: row.id,
    status: row.status,
    simulatedValueCents: row.simulated_value_cents,
    insuredValueCents: row.insured_value_cents,
    deliveryCodeRequested: row.delivery_code_requested,
    deliveryCodeStatus: row.delivery_code_status as ServiceStatus,
    insuranceStatus: row.insurance_status as ServiceStatus,
    barcode: row.barcode,
    blockReason: row.block_reason,
    errorMessage: row.error_message,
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
    createdAt: row.created_at,
  };
}

export async function listSandboxTests(shop: string, orderId: string): Promise<SandboxTestResult[]> {
  const rows = await query<Row>(
    `SELECT ${COLUMNS} FROM postnl_sandbox_tests WHERE shop_domain = $1 AND order_id = $2 ORDER BY created_at DESC LIMIT 10`,
    [shop, orderId]
  );
  return rows.map(toResult);
}

function sanitizeRequest(request: PostnlShipmentRequest): unknown {
  return { ...request, Addresses: request.Addresses.map(a => ({ ...a, Name: undefined, Street: undefined, HouseNr: undefined, Zipcode: undefined })), Contacts: undefined };
}

function sanitizeResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const body = raw as { ResponseShipments?: Record<string, unknown>[] };
  if (!Array.isArray(body.ResponseShipments)) return raw;
  return { ...body, ResponseShipments: body.ResponseShipments.map(s => ({ ...s, Labels: s.Labels ? "(verwijderd)" : undefined })) };
}

/**
 * Runs a PostNL label request against the SANDBOX only, using a value the
 * caller picks instead of the order's real line-item total — purely so a
 * zero/unrealistic test order (e.g. #2129) can still exercise the real
 * insurance-tier and delivery-code logic. Nothing about the real Shopify
 * order (price, inventory, fulfilment, customer data) is touched: this
 * writes only to postnl_sandbox_tests, a table entirely separate from
 * postnl_shipments, and a fictional receiver is used rather than the
 * order's real shipping address.
 *
 * Hard safety gate: this throws immediately, before calling PostNL or
 * writing anything, unless the global settings are in test mode — a
 * simulated value can never reach a production PostNL submission, however
 * this function is called.
 */
export async function runSandboxTest(
  shop: string, orderId: string, orderName: string | undefined, simulatedValueCents: number,
  options?: { skipTestModeGuard?: boolean }
): Promise<SandboxTestResult> {
  const settings = await getPostnlSettings();
  // The Shopify control screen's own sandbox-test button must still only
  // run while the shop-wide sandbox/production switch is on sandbox, so a
  // merchant can't be confused about which key/host their test used. The
  // mobile print-test page is a different, always-sandbox-only feature
  // (never confirm=true, never the production key) with no such switch of
  // its own, so it opts out of this guard instead of being blocked by
  // whatever Twan's control screen happens to be set to right now.
  if (!settings.testMode && !options?.skipTestModeGuard) {
    throw new Error("Sandboxtests met een gesimuleerde productwaarde zijn alleen beschikbaar in testmodus.");
  }
  if (!Number.isSafeInteger(simulatedValueCents) || simulatedValueCents <= 0) {
    throw new Error("Ongeldige gesimuleerde productwaarde.");
  }

  const sender = {
    name: settings.senderName ?? undefined,
    company: settings.senderCompany ?? undefined,
    address1: settings.senderStreet && settings.senderHousenr ? `${settings.senderStreet} ${settings.senderHousenr}${settings.senderHousenrExt ?? ""}` : undefined,
    zip: settings.senderZipcode ?? undefined,
    city: settings.senderCity ?? undefined,
    countryCode: settings.senderCountry,
  };
  if (!settings.customerNumber || !settings.customerCode || !settings.locationCode || !sender.address1 || !sender.zip || !sender.city) {
    throw new Error("PostNL-instellingen (klantnummer/klantcode/locatiecode of afzendergegevens) zijn nog niet volledig ingevuld.");
  }

  // Exactly the same insurance-decision function used in production — the
  // whole point of this feature is testing that logic with a chosen value,
  // not a separate copy of it.
  const decision = decideInsurance(settings, simulatedValueCents);

  const [{ id }] = await query<{ id: number }>(
    `INSERT INTO postnl_sandbox_tests (shop_domain, order_id, order_name, simulated_value_cents, insured_value_cents, delivery_code_requested, delivery_code_status, insurance_status, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending') RETURNING id`,
    [
      shop, orderId, orderName ?? null, simulatedValueCents,
      decision.insured ? Math.round(Number(decision.insuredValueEur) * 100) : null,
      decision.deliveryCodeRequired,
      decision.deliveryCodeRequired ? "enabled" : "not_applicable",
      decision.insured ? "enabled" : "not_applicable",
    ]
  );

  if (decision.blocked) {
    await query(`UPDATE postnl_sandbox_tests SET status = 'blocked', block_reason = $1 WHERE id = $2`, [decision.blockReason, id]);
    const [row] = await query<Row>(`SELECT ${COLUMNS} FROM postnl_sandbox_tests WHERE id = $1`, [id]);
    return toResult(row);
  }

  function buildAddress(address: { name?: string; company?: string; address1?: string; zip?: string; city?: string; countryCode?: string }, type: "01" | "02") {
    const streetMatch = (address.address1 ?? "").match(/^(.*?)\s+(\d+[a-zA-Z]?(?:[-\s]\d+)?)\s*$/);
    return {
      AddressType: type, Name: address.name, CompanyName: address.company,
      Street: streetMatch ? streetMatch[1] : address.address1, HouseNr: streetMatch ? streetMatch[2] : undefined,
      Zipcode: (address.zip ?? "").replace(/\s+/g, ""), City: address.city, Countrycode: address.countryCode ?? "NL",
    };
  }

  const productOptions = decision.insured || decision.deliveryCodeRequired
    ? [{ Characteristic: settings.productOptionCharacteristic, Option: settings.productOptionOption }]
    : undefined;

  const request: PostnlShipmentRequest = {
    Addresses: [buildAddress(sender, "02"), buildAddress(FICTIONAL_RECEIVER, "01")],
    Contacts: [{ ContactType: "01", Email: FICTIONAL_RECEIVER.email, TelNr: FICTIONAL_RECEIVER.phone }],
    Amounts: decision.insured && decision.insuredValueEur ? [{ AmountType: "02", Currency: "EUR", Value: decision.insuredValueEur }] : undefined,
    ProductOptions: productOptions,
    ProductCodeDelivery: decision.insured ? settings.productCodeInsured : "3085",
    CodingText: `SANDBOXTEST €${(simulatedValueCents / 100).toFixed(2)} - ${orderName ?? orderId}`,
    CustomerOrderNumber: `${orderName ?? orderId}-TEST-${id}`,
  };

  try {
    // Always the sandbox host + sandbox key, always confirm=false — a
    // simulated value is never submitted with confirm=true, independent of
    // the testMode check above (belt-and-braces: even if that check were
    // ever bypassed, this call still can't create a real shipment).
    const result = await requestPostnlLabel(request, {
      testMode: true,
      customerNumber: settings.customerNumber,
      customerCode: settings.customerCode,
      locationCode: settings.locationCode,
      customerEmail: settings.customerEmail ?? undefined,
      confirm: false,
    });

    const previewPng = await rasterizeLabelPreview(Buffer.from(result.labelPdfBase64, "base64")).catch(() => null);

    const deliveryCodeStatus: ServiceStatus = decision.deliveryCodeRequired ? "requested" : "not_applicable";
    const insuranceStatus: ServiceStatus = decision.insured ? "requested" : "not_applicable";

    await query(
      `UPDATE postnl_sandbox_tests SET
         status = 'preview', barcode = $1, product_code = $2, label_pdf = $3, preview_png = $4, label_format = $5,
         delivery_code_status = $6, insurance_status = $7, http_status = $8, api_version = $9, endpoint_used = $10,
         warnings = $11, postnl_errors = '[]'::jsonb, sanitized_request = $12, sanitized_response = $13
       WHERE id = $14`,
      [
        result.barcode, request.ProductCodeDelivery, Buffer.from(result.labelPdfBase64, "base64"), previewPng, settings.labelFormat,
        deliveryCodeStatus, insuranceStatus, result.httpStatus, result.apiVersion, result.endpoint,
        JSON.stringify(result.warnings), JSON.stringify(sanitizeRequest(request)), JSON.stringify(sanitizeResponse(result.raw)),
        id,
      ]
    );

    // Always resolves to "preview_not_registered" here, since this flow
    // never uses confirm=true — run anyway for a consistent, honest signal
    // in the UI rather than leaving it at "not_checked".
    const registration = await verifyShipmentRegistration({
      barcode: result.barcode,
      testMode: true,
      wasConfirmed: false,
      productCode: request.ProductCodeDelivery,
      insuredValueCents: decision.insured ? Math.round(Number(decision.insuredValueEur) * 100) : null,
      deliveryCodeRequired: decision.deliveryCodeRequired,
      productOptionCharacteristic: settings.productOptionCharacteristic,
      productOptionOption: settings.productOptionOption,
    }).catch((err): RegistrationCheckResult => ({
      status: "check_failed",
      blocked: false,
      details: { checkedAt: new Date().toISOString(), expected: { productCode: request.ProductCodeDelivery, insuredValueCents: null, characteristic: null, option: null }, mismatches: [], error: err instanceof Error ? err.message : "Onbekende fout bij statuscontrole." },
    }));
    await query(
      `UPDATE postnl_sandbox_tests SET registration_status = $1, registration_checked_at = $2, registration_details = $3, verification_blocked = $4 WHERE id = $5`,
      [registration.status, registration.details.checkedAt, JSON.stringify(registration.details), registration.blocked, id]
    );
  } catch (err) {
    const httpStatus = err instanceof PostnlApiError ? err.status : null;
    const errorsBody = err instanceof PostnlApiError ? (err.body as { Errors?: unknown })?.Errors ?? err.body : null;
    const message = err instanceof PostnlApiError
      ? `${err.message} ${JSON.stringify(err.body).slice(0, 500)}`
      : err instanceof Error ? err.message : "Onbekende fout bij PostNL.";
    await query(
      `UPDATE postnl_sandbox_tests SET status = 'error', error_message = $1, http_status = $2, postnl_errors = $3, sanitized_request = $4 WHERE id = $5`,
      [message.slice(0, 2000), httpStatus, JSON.stringify(errorsBody), JSON.stringify(sanitizeRequest(request)), id]
    );
  }

  const [row] = await query<Row>(`SELECT ${COLUMNS} FROM postnl_sandbox_tests WHERE id = $1`, [id]);
  return toResult(row);
}

export async function recheckSandboxTestRegistration(id: number): Promise<SandboxTestResult | null> {
  const [row] = await query<Row>(`SELECT ${COLUMNS} FROM postnl_sandbox_tests WHERE id = $1`, [id]);
  if (!row?.barcode) return row ? toResult(row) : null;

  const settings = await getPostnlSettings();
  const registration = await verifyShipmentRegistration({
    barcode: row.barcode,
    testMode: true,
    wasConfirmed: false,
    productCode: row.product_code ?? "3085",
    insuredValueCents: row.insurance_status === "not_applicable" ? null : row.insured_value_cents,
    deliveryCodeRequired: row.delivery_code_status !== "not_applicable",
    productOptionCharacteristic: settings.productOptionCharacteristic,
    productOptionOption: settings.productOptionOption,
  });
  await query(
    `UPDATE postnl_sandbox_tests SET registration_status = $1, registration_checked_at = $2, registration_details = $3, verification_blocked = $4 WHERE id = $5`,
    [registration.status, registration.details.checkedAt, JSON.stringify(registration.details), registration.blocked, id]
  );
  const [updated] = await query<Row>(`SELECT ${COLUMNS} FROM postnl_sandbox_tests WHERE id = $1`, [id]);
  return toResult(updated);
}

export async function getSandboxTestLabelPdf(id: number): Promise<Buffer | null> {
  const [row] = await query<{ label_pdf: Buffer | null }>("SELECT label_pdf FROM postnl_sandbox_tests WHERE id = $1", [id]);
  return row?.label_pdf ?? null;
}

export async function getSandboxTestLabelPreview(id: number): Promise<Buffer | null> {
  const [row] = await query<{ preview_png: Buffer | null }>("SELECT preview_png FROM postnl_sandbox_tests WHERE id = $1", [id]);
  return row?.preview_png ?? null;
}
