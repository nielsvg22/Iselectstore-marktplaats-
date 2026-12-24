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

export interface ShipmentPlan extends InsuranceDecision {
  /** The PostNL ProductCodeDelivery to submit — null only when blocked. */
  productCode: string | null;
}

/**
 * Destination-aware wrapper around decideInsurance(), added to support
 * Belgium alongside the existing, UNCHANGED Dutch logic.
 *
 * NL keeps using decideInsurance() exactly as before — nothing about its
 * behaviour changes here.
 *
 * BE is a separate product family at PostNL (confirmed to exist via
 * PostNL's own changelog: senders were required to migrate off the
 * generic "Parcels EU" code 4944 onto a dedicated "Parcels
 * Netherlands-Belgium" product by 2022):
 *   - settings.productCodeBelgium must be filled in (confirmed with PostNL
 *     by a human) before ANY Belgian shipment can be registered at all.
 *   - Ontvangstcode (Delivery Code) was initially blocked for Belgium here
 *     because PostNL did not offer it outside NL-domestic shipments at the
 *     time this was built. PostNL's own changelog (11-08-2026, "Improvements
 *     to the Delivery Code Service") later announced the SMS-fallback
 *     feature — and with it, the Delivery Code service itself — would be
 *     extended from "NL → NL and BE → NL" to also cover "NL → BE" shipments
 *     "later this quarter" (Q3 2026). Re-tested empirically against PostNL's
 *     own sandbox (confirm=false) in December 2026: both 4941 and 4946,
 *     combined with the same ProductOption (Characteristic 004/Option 020)
 *     used for NL, are now accepted for a Belgian receiver address without
 *     any validation error — consistent with that rollout having completed.
 *     Delivery Code for BE therefore now uses the exact same
 *     settings.deliveryCodeEnabled / settings.deliveryCodeMinValueCents gate
 *     as NL, computed by decideInsurance() below exactly like for NL.
 *   - Insurance (PostNL's Amounts/AmountType "02") was empirically
 *     confirmed against PostNL's own sandbox API to be accepted without
 *     any validation error for this product code combined with a Belgian
 *     receiver address, so an order that needs insurance is sent insured
 *     rather than blocked, exactly like NL.
 *
 * Any other destination remains unsupported (blocked) exactly as before.
 */
export function decidePostnlShipmentPlan(settings: PostnlSettings, orderValueCents: number, countryCode: string | undefined): ShipmentPlan {
  if (countryCode === "NL") {
    const decision = decideInsurance(settings, orderValueCents);
    return { ...decision, productCode: decision.blocked ? null : (decision.insured ? settings.productCodeInsured : "3085") };
  }

  if (countryCode === "BE") {
    if (!settings.productCodeBelgium?.trim()) {
      return {
        insured: false, insuredValueEur: null, deliveryCodeRequired: false, blocked: true,
        blockReason: "PostNL-productcode voor België is nog niet ingesteld. Vraag de juiste productcode op bij PostNL (of bekijk je PostNL Zakelijk-contract) en vul deze in bij de PostNL-instellingen voordat Belgische bestellingen automatisch kunnen worden aangemeld.",
        productCode: null,
      };
    }
    const decision = decideInsurance(settings, orderValueCents);
    if (decision.blocked) {
      return { ...decision, productCode: null };
    }
    return { ...decision, productCode: settings.productCodeBelgium.trim() };
  }

  return {
    insured: false, insuredValueEur: null, deliveryCodeRequired: false, blocked: true,
    blockReason: "Automatische PostNL-aanmelding ondersteunt vooralsnog Nederlandse en Belgische eurobestellingen.",
    productCode: null,
  };
}
