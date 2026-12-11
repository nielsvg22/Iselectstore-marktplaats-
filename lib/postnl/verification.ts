import { getPostnlShippingStatus } from "./client";

export type RegistrationStatus = "not_checked" | "preview_not_registered" | "verified" | "mismatch" | "not_found" | "check_failed";

export interface RegistrationCheckExpectation {
  barcode: string;
  testMode: boolean;
  /** Whether this submission used confirm=true — only then do we expect PostNL to actually have it on file. */
  wasConfirmed: boolean;
  productCode: string;
  insuredValueCents: number | null;
  deliveryCodeRequired: boolean;
  productOptionCharacteristic: string;
  productOptionOption: string;
}

export interface RegistrationCheckResult {
  status: RegistrationStatus;
  blocked: boolean;
  details: {
    checkedAt: string;
    barcodeMatch?: boolean;
    productCodeMatch?: boolean;
    insuredValueMatch?: boolean;
    deliveryCodeOptionMatch?: boolean;
    expected: {
      productCode: string;
      insuredValueCents: number | null;
      characteristic: string | null;
      option: string | null;
    };
    found?: {
      productCode?: string;
      productDescription?: string;
      insuredValueCents?: number;
      productOptions?: { characteristicCode?: string; optionCode?: string }[];
      statusDescription?: string;
    };
    mismatches: string[];
    error?: string;
  };
}

/**
 * Independently verifies, via PostNL's own Shipping Status API (a separate
 * system from the Labelling API that created the shipment), that what
 * PostNL actually has on file matches what we asked for: the barcode, the
 * product code, the insured amount, and the delivery-code ProductOptions
 * (Characteristic 004 / Option 020). A successful label response alone is
 * never treated as proof — this is the proof-seeking step.
 *
 * A confirm=false (sandbox preview) shipment is never registered at
 * PostNL at all — "No shipment found" there is the CORRECT, expected
 * outcome ("preview_not_registered"), not a failure. Only a confirm=true
 * submission that PostNL can't find, or whose on-file values don't match
 * what was requested, is treated as a real problem ("not_found" /
 * "mismatch") and blocks releasing the label.
 */
export async function verifyShipmentRegistration(expectation: RegistrationCheckExpectation): Promise<RegistrationCheckResult> {
  const checkedAt = new Date().toISOString();
  const expected = {
    productCode: expectation.productCode,
    insuredValueCents: expectation.insuredValueCents,
    characteristic: expectation.deliveryCodeRequired ? expectation.productOptionCharacteristic : null,
    option: expectation.deliveryCodeRequired ? expectation.productOptionOption : null,
  };

  let status;
  try {
    status = await getPostnlShippingStatus(expectation.barcode, expectation.testMode);
  } catch (err) {
    return {
      status: "check_failed",
      blocked: expectation.deliveryCodeRequired || expectation.insuredValueCents != null,
      details: { checkedAt, expected, mismatches: [], error: err instanceof Error ? err.message : "Onbekende fout bij statuscontrole." },
    };
  }

  if (!status.found) {
    if (!expectation.wasConfirmed) {
      // Correct, expected outcome for a sandbox label preview.
      return { status: "preview_not_registered", blocked: false, details: { checkedAt, expected, mismatches: [] } };
    }
    // A confirmed (real or confirm=true-sandbox) shipment that PostNL
    // can't find at all is a genuine problem — never silently accepted.
    return {
      status: "not_found",
      blocked: true,
      details: { checkedAt, expected, mismatches: ["PostNL heeft deze zending niet geregistreerd, terwijl deze wel bevestigd (confirm=true) is aangemeld."] },
    };
  }

  const mismatches: string[] = [];
  const barcodeMatch = status.barcode === expectation.barcode;
  if (!barcodeMatch) mismatches.push(`Barcode komt niet overeen (verwacht ${expectation.barcode}, PostNL geeft ${status.barcode ?? "—"}).`);

  const normalizeCode = (value: string | undefined) => (value ?? "").replace(/^0+/, "") || "0";
  const productCodeMatch = normalizeCode(status.productCode) === normalizeCode(expectation.productCode);
  if (!productCodeMatch) mismatches.push(`Productcode komt niet overeen (verwacht ${expectation.productCode}, PostNL geeft ${status.productCode ?? "—"}).`);

  let insuredValueMatch: boolean | undefined;
  if (expectation.insuredValueCents != null) {
    insuredValueMatch = status.insuredValueCents === expectation.insuredValueCents;
    if (!insuredValueMatch) {
      mismatches.push(`Verzekerd bedrag komt niet overeen (verwacht €${(expectation.insuredValueCents / 100).toFixed(2)}, PostNL geeft ${status.insuredValueCents != null ? "€" + (status.insuredValueCents / 100).toFixed(2) : "—"}).`);
    }
  }

  // A shipment can carry several ProductOptions at once (PostNL's JSON
  // collapses a single option into one object but renders an array as
  // soon as there's more than one) — search all of them, not just a
  // single expected slot, for the delivery-code combination.
  let deliveryCodeOptionMatch: boolean | undefined;
  if (expectation.deliveryCodeRequired) {
    deliveryCodeOptionMatch = status.productOptions.some(option =>
      normalizeCode(option.characteristicCode) === normalizeCode(expectation.productOptionCharacteristic) &&
      normalizeCode(option.optionCode) === normalizeCode(expectation.productOptionOption)
    );
    if (!deliveryCodeOptionMatch) {
      const foundList = status.productOptions.length
        ? status.productOptions.map(o => `Characteristic ${o.characteristicCode ?? "—"}/Option ${o.optionCode ?? "—"}`).join(", ")
        : "geen";
      mismatches.push(`Ontvangstcode-optie niet gevonden bij PostNL (verwacht Characteristic ${expectation.productOptionCharacteristic}/Option ${expectation.productOptionOption}, PostNL geeft: ${foundList}).`);
    }
  }

  const found = {
    productCode: status.productCode,
    productDescription: status.productDescription,
    insuredValueCents: status.insuredValueCents,
    productOptions: status.productOptions,
    statusDescription: status.statusDescription,
  };

  if (mismatches.length > 0) {
    return { status: "mismatch", blocked: true, details: { checkedAt, barcodeMatch, productCodeMatch, insuredValueMatch, deliveryCodeOptionMatch, expected, found, mismatches } };
  }

  return { status: "verified", blocked: false, details: { checkedAt, barcodeMatch, productCodeMatch, insuredValueMatch, deliveryCodeOptionMatch, expected, found, mismatches: [] } };
}
