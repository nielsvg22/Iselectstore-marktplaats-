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
  options: { testMode: boolean; customerNumber: string; customerCode: string; locationCode: string; customerEmail?: string; confirm: boolean }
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
        // Confirmed in the Labelling API's own swagger.json ("E-mail
        // address of the customer"). Without this, PostNL has no email on
        // file for the shipment, so a drop-off at the counter falls back
        // to asking for one to be typed in manually instead of sending the
        // proof-of-shipment email automatically, as it does when a
        // shipment is created while logged into Twan's own PostNL account.
        ...(options.customerEmail ? { Email: options.customerEmail } : {}),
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

// Shipping Status API (v2) — a SEPARATE PostNL system from the Labelling
// API above, confirmed live via its own swagger.json
// (https://api-sandbox.postnl.nl/shipment/v2/status/swagger.json). Used to
// independently verify what PostNL itself has on file for a barcode,
// rather than trusting our own request as proof.
const STATUS_API_VERSION = "v2";
const STATUS_ENDPOINT_PATH = `/shipment/${STATUS_API_VERSION}/status/barcode`;

export interface PostnlShippingStatus {
  found: boolean;
  httpStatus: number;
  endpoint: string;
  apiVersion: string;
  raw: unknown;
  barcode?: string;
  productCode?: string;
  productDescription?: string;
  insuredValueCents?: number;
  /** Every ProductOption PostNL has on file — a shipment can carry more than one. */
  productOptions: { characteristicCode?: string; optionCode?: string }[];
  statusDescription?: string;
}

function parseEuroAmount(value: string | undefined): number | undefined {
  // PostNL's status API returns amounts as "EUR1250.00" — not a separable
  // {Currency, Value} pair like the Labelling API's own Amounts field.
  if (!value) return undefined;
  const match = value.match(/([\d.]+)\s*$/);
  if (!match) return undefined;
  return Math.round(Number(match[1]) * 100);
}

/**
 * Looks up what PostNL's Shipping Status system has registered for a
 * barcode. A `confirm=false` label preview is never registered here (the
 * API returns a "No shipment found" warning, not an error) — that is the
 * expected, correct result for a sandbox preview, not a failure.
 */
export async function getPostnlShippingStatus(barcode: string, testMode: boolean): Promise<PostnlShippingStatus> {
  const url = `${base(testMode)}${STATUS_ENDPOINT_PATH}/${encodeURIComponent(barcode)}?detail=true&language=NL`;
  const res = await fetch(url, {
    method: "GET",
    headers: { Accept: "application/json", apikey: apiKey(testMode) },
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
    throw new PostnlApiError(`PostNL-statuscontrole mislukt (HTTP ${res.status}).`, res.status, body);
  }

  const parsed = body as {
    Warnings?: { Code?: string; Message?: string }[];
    CompleteStatus?: { Shipment?: Record<string, unknown> };
    CurrentStatus?: { Shipment?: Record<string, unknown> };
  };
  const notFound = parsed.Warnings?.some(w => w.Message === "No shipment found" || w.Code === "2");
  if (notFound || (!parsed.CompleteStatus?.Shipment && !parsed.CurrentStatus?.Shipment)) {
    return { found: false, httpStatus: res.status, endpoint: url, apiVersion: STATUS_API_VERSION, raw: body, productOptions: [] };
  }

  const shipment = (parsed.CompleteStatus?.Shipment ?? parsed.CurrentStatus?.Shipment) as {
    Barcode?: string;
    ProductCode?: string;
    ProductDescription?: string;
    Amount?: { VerzekerdBedrag?: string };
    // PostNL's JSON (converted from XML) collapses a single ProductOption
    // into one object, but renders it as an ARRAY as soon as a shipment
    // carries more than one — confirmed empirically: a shipment with the
    // delivery-code option alongside others came back as an array and was
    // missed entirely by code that only checked a single object.
    ProductOptions?: { CharacteristicCode?: string; OptionCode?: string } | { CharacteristicCode?: string; OptionCode?: string }[];
    Status?: { StatusDescription?: string };
  };

  const productOptions = (Array.isArray(shipment.ProductOptions) ? shipment.ProductOptions : shipment.ProductOptions ? [shipment.ProductOptions] : [])
    .map(option => ({ characteristicCode: option.CharacteristicCode, optionCode: option.OptionCode }));

  return {
    found: true,
    httpStatus: res.status,
    endpoint: url,
    apiVersion: STATUS_API_VERSION,
    raw: body,
    barcode: shipment.Barcode,
    productCode: shipment.ProductCode,
    productDescription: shipment.ProductDescription,
    insuredValueCents: parseEuroAmount(shipment.Amount?.VerzekerdBedrag),
    productOptions,
    statusDescription: shipment.Status?.StatusDescription,
  };
}
