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
 * Netherlands-Belgium" product by 2022), but the exact product code and
 * whether/how insurance combines with it could NOT be confirmed from
 * PostNL's official documentation in this session. Per the explicit
 * instruction never to invent a product code or silently ship uninsured:
 *   - settings.productCodeBelgium must be filled in (confirmed with PostNL
 *     by a human) before ANY Belgian shipment can be registered at all.
 *   - Ontvangstcode is never requested for Belgium (PostNL does not offer
 *     it outside NL-domestic shipments).
 *   - If the order's value would require insurance (same thresholds as
 *     NL, for a consistent/understood tiering), the shipment is BLOCKED
 *     rather than sent uninsured or with an unverified insurance
 *     parameter — insuring a Belgian shipment via this API is not yet
 *     confirmed to work.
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
    if (decision.insured) {
      return {
        insured: false, insuredValueEur: null, deliveryCodeRequired: false, blocked: true,
        blockReason: `Deze bestelling (€${(orderValueCents / 100).toFixed(2)}) zou verzekerd moeten worden verzonden, maar verzekering voor België is nog niet bevestigd bij PostNL. Controleer deze bestelling handmatig in plaats van ze onverzekerd te versturen.`,
        productCode: null,
      };
    }
    return { insured: false, insuredValueEur: null, deliveryCodeRequired: false, blocked: false, blockReason: null, productCode: settings.productCodeBelgium.trim() };
  }

  return {
    insured: false, insuredValueEur: null, deliveryCodeRequired: false, blocked: true,
    blockReason: "Automatische PostNL-aanmelding ondersteunt vooralsnog Nederlandse en Belgische eurobestellingen.",
    productCode: null,
  };
}
