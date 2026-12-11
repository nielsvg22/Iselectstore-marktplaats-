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
  if (!order.completeLineItems || order.lineItems.length !== 1 ||
      order.lineItems[0].quantity !== 1 || !order.lineItems[0].requiresShipping || order.lineItems[0].giftCard) {
    return "Controleer deze bestelling handmatig. Automatisch aanmelden ondersteunt één verzendbaar artikel in één pakket.";
  }
  if (order.shippingAddress?.countryCode !== "NL" || order.currency !== "EUR") {
    return "Automatische PostNL-aanmelding ondersteunt vooralsnog Nederlandse eurobestellingen.";
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(order.subtotal) || (!order.taxesIncluded && !/^0(?:\.0{1,2})?$/.test(order.totalTax))) {
    return "De verzekerbare productwaarde inclusief eventuele btw moet handmatig worden gecontroleerd.";
  }
  return null;
}
