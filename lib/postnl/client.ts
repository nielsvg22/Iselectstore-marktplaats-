// Client for PostNL's Labelling API (v2_2) — the API confirmed live via its
// own swagger.json (https://api-sandbox.postnl.nl/v1/shipment/swagger.json):
// single endpoint POST /shipment/v2_2/label, auth via an "apikey" header.
// Sandbox and production are different hosts with different keys; the real
// key provided for this account is a PRODUCTION key (verified: it returns
// 401 against api-sandbox.postnl.nl and 200 against api.postnl.nl).
const SANDBOX_BASE = "https://api-sandbox.postnl.nl";
const PRODUCTION_BASE = "https://api.postnl.nl";

export interface PostnlAddress {
  AddressType: string; // "01" = receiver, "02" = sender, "08" = return address (per PostNL docs)
  City?: string;
  CompanyName?: string;
  Countrycode: string;
  FirstName?: string;
  Name?: string;
  Street?: string;
  HouseNr?: string;
  HouseNrExt?: string;
  Zipcode?: string;
}

export interface PostnlContact {
  ContactType: string; // "01" = receiver
  Email?: string;
  SMSNr?: string;
  TelNr?: string;
}

export interface PostnlAmount {
  AmountType: string; // "02" = insured value, per the swagger's own description
  Currency: string;
  Value: string;
}

export interface PostnlProductOption {
  Characteristic: string;
  Option: string;
}

export interface PostnlShipmentRequest {
  Addresses: PostnlAddress[];
  Contacts?: PostnlContact[];
  Amounts?: PostnlAmount[];
  ProductOptions?: PostnlProductOption[];
  ProductCodeDelivery: string;
  Dimension?: { Weight: string };
  CustomerOrderNumber?: string;
  CodingText?: string;
  // Optional: the empirical production test during research (see research
  // notes) got a barcode back from PostNL without the caller supplying one,
  // so this is left for PostNL to generate rather than fetched from the
  // separate Barcode API, which this integration does not call.
  Barcode?: string;
}

export interface PostnlLabelResult {
  barcode: string;
  labelPdfBase64: string;
  raw: unknown;
  httpStatus: number;
  warnings: unknown[];
  endpoint: string;
  apiVersion: string;
}

export class PostnlApiError extends Error {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

const API_VERSION = "v2_2";
const ENDPOINT_PATH = `/shipment/${API_VERSION}/label`;

function base(testMode: boolean): string {
  return testMode ? SANDBOX_BASE : PRODUCTION_BASE;
}

/**
 * Sandbox and production keys are two entirely separate PostNL API keys on
 * two separate hosts — never the same secret used against both, and never
 * a fallback from one to the other. testMode picks which one (and which
 * host) is used; there is no code path that can send a sandbox-mode
 * request to the production host or vice versa.
 */
function apiKey(testMode: boolean): string {
  const key = testMode ? process.env.POSTNL_SANDBOX_API_KEY : process.env.POSTNL_API_KEY;
  if (!key) {
    throw new Error(testMode ? "POSTNL_SANDBOX_API_KEY is niet geconfigureerd." : "POSTNL_API_KEY is niet geconfigureerd.");
  }
  return key;
}

/**
 * Requests a shipment label from PostNL. `confirm=false` generates a label
 * preview WITHOUT manifesting/confirming a real, billable shipment (per
 * PostNL's documented Confirm semantics) — this is the only mode used
 * anywhere in this codebase while testMode is on, so development can never
 * create a real paid shipment by accident.
 */
export async function requestPostnlLabel(
  request: PostnlShipmentRequest,
  options: { testMode: boolean; customerNumber: string; customerCode: string; locationCode: string; confirm: boolean }
): Promise<PostnlLabelResult> {
  const url = `${base(options.testMode)}${ENDPOINT_PATH}?confirm=${options.confirm ? "true" : "false"}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: apiKey(options.testMode) },
    body: JSON.stringify({
      Customer: {
        CustomerNumber: options.customerNumber,
        CustomerCode: options.customerCode,
        CollectionLocation: options.locationCode,
      },
      Message: {
        MessageID: crypto.randomUUID(),
        MessageTimeStamp: new Date().toISOString().replace("T", " ").slice(0, 19),
        Printertype: "Label",
      },
      Shipments: [request],
    }),
    cache: "no-store",
  });

  const text = await res.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }

  if (!res.ok) {
    throw new PostnlApiError(`PostNL label-aanvraag mislukt (HTTP ${res.status}).`, res.status, body);
  }

  const parsed = body as { ResponseShipments?: { Barcode: string; Labels: { Content: string }[]; Errors?: unknown[]; Warnings?: unknown[] }[]; Errors?: unknown[]; Warnings?: unknown[] };
  const shipment = parsed.ResponseShipments?.[0];
  if (!shipment || !shipment.Barcode || !shipment.Labels?.[0]?.Content) {
    throw new PostnlApiError("PostNL gaf geen geldig label terug.", res.status, body);
  }
  const errors = [...(parsed.Errors ?? []), ...(shipment.Errors ?? [])];
  if (errors.length > 0) {
    throw new PostnlApiError("PostNL meldde fouten bij deze zending.", res.status, body);
  }

  return {
    barcode: shipment.Barcode,
    labelPdfBase64: shipment.Labels[0].Content,
    raw: body,
    httpStatus: res.status,
    warnings: [...(parsed.Warnings ?? []), ...(shipment.Warnings ?? [])],
    endpoint: url,
    apiVersion: API_VERSION,
  };
}
