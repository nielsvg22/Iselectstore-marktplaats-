import { PostnlSettings } from "./settingsService";

export interface InsuranceDecision {
  /** Whether the order qualifies for (and requires) insured shipping at all. */
  insured: boolean;
  /** The insured amount to submit to PostNL, in whole euros as PostNL expects ("1000.00"). */
  insuredValueEur: string | null;
  /** Whether a delivery code must be requested for this shipment. */
  deliveryCodeRequired: boolean;
  /** Set when the order's value exceeds what PostNL can insure — the caller must block, never silently ship uninsured. */
  blocked: boolean;
  blockReason: string | null;
}

/**
 * Picks the lowest insured-amount tier (in insuranceStepCents increments)
 * that still covers the order's value, mirroring the "laagst beschikbare
 * verzekeringsbedrag dat voldoende dekking biedt" requirement. An order
 * worth more than insuranceMaxCents is never silently shipped uninsured or
 * under-insured — it's reported back as blocked so a human decides.
 */
export function decideInsurance(settings: PostnlSettings, orderValueCents: number): InsuranceDecision {
  if (!Number.isSafeInteger(orderValueCents) || orderValueCents <= 0) {
    return { insured: false, insuredValueEur: null, deliveryCodeRequired: false, blocked: true, blockReason: "invalid-order-value" };
  }

  const deliveryCodeRequired = settings.deliveryCodeEnabled && orderValueCents >= settings.deliveryCodeMinValueCents;

  if (!settings.insuranceEnabled || orderValueCents < settings.insuranceStepCents) {
    // Below the lowest configured tier: no insurance needed, but a
    // delivery code can still be required independently (e.g. for
    // valuable-but-below-the-insurance-floor items).
    return { insured: false, insuredValueEur: null, deliveryCodeRequired, blocked: false, blockReason: null };
  }

  if (orderValueCents > settings.insuranceMaxCents) {
    return {
      insured: false,
      insuredValueEur: null,
      deliveryCodeRequired,
      blocked: true,
      blockReason: `Bestelwaarde (€${(orderValueCents / 100).toFixed(2)}) overschrijdt het maximaal verzekerbare bedrag (€${(settings.insuranceMaxCents / 100).toFixed(2)}).`,
    };
  }

  const tiers = Math.ceil(orderValueCents / settings.insuranceStepCents);
  const insuredValueCents = Math.min(tiers * settings.insuranceStepCents, settings.insuranceMaxCents);
  return {
    insured: true,
    insuredValueEur: (insuredValueCents / 100).toFixed(2),
    deliveryCodeRequired,
    blocked: false,
    blockReason: null,
  };
}
