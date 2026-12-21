import type { getOrderForShipment } from "../shopify/client";

type ShipmentOrder = NonNullable<Awaited<ReturnType<typeof getOrderForShipment>>>;

export function automaticPostnlRates(): string[] {
  return (process.env.POSTNL_AUTO_SHIPPING_RATES ?? "").split("|").map(rate => rate.trim()).filter(Boolean);
}

export function isAutomaticPostnlEnabled(): boolean {
  return process.env.POSTNL_AUTO_LABELS_ENABLED === "true" && automaticPostnlRates().length > 0;
}

export function automaticPostnlBlockReason(order: ShipmentOrder, rates: string[]): string | null {
  if (order.test || order.cancelled || order.financialStatus !== "PAID" || order.fulfillmentStatus !== "UNFULFILLED") {
    return "Automatische aanmelding vereist een betaalde, open bestelling zonder eerdere verzending.";
  }
  if (order.shippingRates.length !== 1 || !rates.includes(order.shippingRates[0])) {
    return "Deze verzendmethode is niet ingesteld voor automatische PostNL-aanmelding.";
  }
  // Meerdere artikelen/aantallen passen gewoon samen in één pakket/label —
  // alleen een regel die niet verzonden hoeft te worden (bijv. een
  // cadeaubon) blokkeert nog automatische aanmelding. orderValueCents in
  // shipment.ts telt hiervoor al de hele bestelling (order.subtotal) mee,
  // niet alleen lineItems[0], dus deze versoepeling vereiste geen wijziging
  // daar.
  if (!order.completeLineItems || order.lineItems.length === 0 ||
      order.lineItems.some((item) => !item.requiresShipping || item.giftCard)) {
    return "Controleer deze bestelling handmatig. Automatisch aanmelden ondersteunt geen cadeaubonnen of artikelen zonder verzending.";
  }
  if (!["NL", "BE"].includes(order.shippingAddress?.countryCode ?? "") || order.currency !== "EUR") {
    return "Automatische PostNL-aanmelding ondersteunt vooralsnog Nederlandse en Belgische eurobestellingen.";
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(order.subtotal) || (!order.taxesIncluded && !/^0(?:\.0{1,2})?$/.test(order.totalTax))) {
    return "De verzekerbare productwaarde inclusief eventuele btw moet handmatig worden gecontroleerd.";
  }
  return null;
}
