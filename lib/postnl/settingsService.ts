import { query } from "../db";

export interface PostnlSettings {
  customerNumber: string | null;
  customerCode: string | null;
  locationCode: string | null;
  /**
   * PostNL's Shipment API has a top-level Customer.Email field ("E-mail
   * address of the customer", confirmed in the Labelling API's own
   * swagger). Filling this in is what makes PostNL send the automatic
   * proof-of-shipment email at drop-off that Twan was used to getting when
   * creating shipments through his own PostNL account — our Customer
   * object never sent it before, which is why the counter started asking
   * for a manually typed-in email instead.
   */
  customerEmail: string | null;
  senderName: string | null;
  senderCompany: string | null;
  senderStreet: string | null;
  senderHousenr: string | null;
  senderHousenrExt: string | null;
  senderZipcode: string | null;
  senderCity: string | null;
  senderCountry: string;
  returnStreet: string | null;
  returnHousenr: string | null;
  returnZipcode: string | null;
  returnCity: string | null;
  returnCountry: string;
  labelFormat: string;
  labelDescriptionTemplate: string;
  insuranceEnabled: boolean;
  insuranceStepCents: number;
  insuranceMaxCents: number;
  deliveryCodeEnabled: boolean;
  deliveryCodeMinValueCents: number;
  productCodeInsured: string;
  productOptionCharacteristic: string;
  productOptionOption: string;
  /**
   * PostNL's product code for a Netherlands→Belgium shipment. Left null
   * until a human has confirmed the exact code with PostNL (see
   * decidePostnlShipmentPlan() in insurance.ts for why this can't be
   * invented/defaulted) — every Belgian shipment is blocked with a clear
   * message until this is filled in.
   */
  productCodeBelgium: string | null;
  fulfillmentMode: string;
  notifyCustomer: boolean;
  testMode: boolean;
}

interface SettingsRow {
  customer_number: string | null;
  customer_code: string | null;
  location_code: string | null;
  customer_email: string | null;
  sender_name: string | null;
  sender_company: string | null;
  sender_street: string | null;
  sender_housenr: string | null;
  sender_housenr_ext: string | null;
  sender_zipcode: string | null;
  sender_city: string | null;
  sender_country: string;
  return_street: string | null;
  return_housenr: string | null;
  return_zipcode: string | null;
  return_city: string | null;
  return_country: string;
  label_format: string;
  label_description_template: string;
  insurance_enabled: boolean;
  insurance_step_cents: number;
  insurance_max_cents: number;
  delivery_code_enabled: boolean;
  delivery_code_min_value_cents: number;
  product_code_insured: string;
  product_option_characteristic: string;
  product_option_option: string;
  product_code_belgium: string | null;
  fulfillment_mode: string;
  notify_customer: boolean;
  test_mode: boolean;
}

function fromRow(row: SettingsRow): PostnlSettings {
  return {
    customerNumber: row.customer_number,
    customerCode: row.customer_code,
    locationCode: row.location_code,
    customerEmail: row.customer_email,
    senderName: row.sender_name,
    senderCompany: row.sender_company,
    senderStreet: row.sender_street,
    senderHousenr: row.sender_housenr,
    senderHousenrExt: row.sender_housenr_ext,
    senderZipcode: row.sender_zipcode,
    senderCity: row.sender_city,
    senderCountry: row.sender_country,
    returnStreet: row.return_street,
    returnHousenr: row.return_housenr,
    returnZipcode: row.return_zipcode,
    returnCity: row.return_city,
    returnCountry: row.return_country,
    labelFormat: row.label_format,
    labelDescriptionTemplate: row.label_description_template,
    insuranceEnabled: row.insurance_enabled,
    insuranceStepCents: row.insurance_step_cents,
    insuranceMaxCents: row.insurance_max_cents,
    deliveryCodeEnabled: row.delivery_code_enabled,
    deliveryCodeMinValueCents: row.delivery_code_min_value_cents,
    productCodeInsured: row.product_code_insured,
    productOptionCharacteristic: row.product_option_characteristic,
    productOptionOption: row.product_option_option,
    productCodeBelgium: row.product_code_belgium,
    fulfillmentMode: row.fulfillment_mode,
    notifyCustomer: row.notify_customer,
    testMode: row.test_mode,
  };
}

const DEFAULTS: PostnlSettings = {
  customerNumber: null,
  customerCode: null,
  locationCode: null,
  customerEmail: null,
  senderName: null,
  senderCompany: null,
  senderStreet: null,
  senderHousenr: null,
  senderHousenrExt: null,
  senderZipcode: null,
  senderCity: null,
  senderCountry: "NL",
  returnStreet: null,
  returnHousenr: null,
  returnZipcode: null,
  returnCity: null,
  returnCountry: "NL",
  labelFormat: "A6",
  labelDescriptionTemplate: "{order_number} - bestelling",
  insuranceEnabled: true,
  insuranceStepCents: 25000,
  insuranceMaxCents: 500000,
  deliveryCodeEnabled: true,
  deliveryCodeMinValueCents: 25000,
  productCodeInsured: "3087",
  productOptionCharacteristic: "004",
  productOptionOption: "020",
  productCodeBelgium: null,
  fulfillmentMode: "manual",
  notifyCustomer: false,
  testMode: true,
};

const COLUMNS =
  "customer_number, customer_code, location_code, customer_email, sender_name, sender_company, sender_street, sender_housenr, sender_housenr_ext, sender_zipcode, sender_city, sender_country, return_street, return_housenr, return_zipcode, return_city, return_country, label_format, label_description_template, insurance_enabled, insurance_step_cents, insurance_max_cents, delivery_code_enabled, delivery_code_min_value_cents, product_code_insured, product_option_characteristic, product_option_option, product_code_belgium, fulfillment_mode, notify_customer, test_mode";

export async function getPostnlSettings(): Promise<PostnlSettings> {
  const rows = await query<SettingsRow>(`SELECT ${COLUMNS} FROM postnl_settings ORDER BY id ASC LIMIT 1`);
  return rows[0] ? fromRow(rows[0]) : DEFAULTS;
}

/**
 * fulfillmentMode is intentionally excluded from what the settings form can
 * change — it's a config-file/DB-migration-only value, not a clickable
 * toggle that could be flipped by accident. Originally always "manual" per
 * the first build brief; a later brief explicitly asked for automatic
 * fulfilment (see attemptAutoFulfillment() in shipment.ts), so "automatic"
 * is now a valid value too — switching to it is still a deliberate,
 * one-off DB change, never something a stray form submit could trigger.
 */
export async function updatePostnlSettings(
  patch: Partial<Omit<PostnlSettings, "fulfillmentMode">>
): Promise<PostnlSettings> {
  const current = await getPostnlSettings();
  const next: PostnlSettings = { ...current, ...patch };

  // The delivery code must never be switchable off while it's required —
  // enforced server-side so a stale/tampered client payload can't disable
  // it just because the UI's own checkbox happened to be unchecked.
  if (next.deliveryCodeMinValueCents <= 0) next.deliveryCodeEnabled = true;

  await query(
    `UPDATE postnl_settings SET
       customer_number = $1, customer_code = $2, location_code = $3,
       sender_name = $4, sender_company = $5, sender_street = $6, sender_housenr = $7, sender_housenr_ext = $8,
       sender_zipcode = $9, sender_city = $10, sender_country = $11,
       return_street = $12, return_housenr = $13, return_zipcode = $14, return_city = $15, return_country = $16,
       label_format = $17, label_description_template = $18,
       insurance_enabled = $19, insurance_step_cents = $20, insurance_max_cents = $21,
       delivery_code_enabled = $22, delivery_code_min_value_cents = $23,
       product_code_insured = $24, product_option_characteristic = $25, product_option_option = $26,
       notify_customer = $27, test_mode = $28, customer_email = $29, product_code_belgium = $30, updated_at = now()
     WHERE id = (SELECT id FROM postnl_settings ORDER BY id ASC LIMIT 1)`,
    [
      next.customerNumber, next.customerCode, next.locationCode,
      next.senderName, next.senderCompany, next.senderStreet, next.senderHousenr, next.senderHousenrExt,
      next.senderZipcode, next.senderCity, next.senderCountry,
      next.returnStreet, next.returnHousenr, next.returnZipcode, next.returnCity, next.returnCountry,
      next.labelFormat, next.labelDescriptionTemplate,
      next.insuranceEnabled, next.insuranceStepCents, next.insuranceMaxCents,
      next.deliveryCodeEnabled, next.deliveryCodeMinValueCents,
      next.productCodeInsured, next.productOptionCharacteristic, next.productOptionOption,
      next.notifyCustomer, next.testMode, next.customerEmail, next.productCodeBelgium,
    ]
  );
  return next;
}
