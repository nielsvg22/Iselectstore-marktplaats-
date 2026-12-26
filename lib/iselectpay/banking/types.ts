/**
 * Bankonafhankelijke betalingsadapter (sectie 7 van de opdracht).
 *
 * Elke echte bankintegratie (Open Banking-API, bankafschrift-import, etc.)
 * implementeert later deze interface — de rest van iSelectPay (paymentService.ts,
 * de API-routes, het betaalscherm) praat uitsluitend tegen dit contract en
 * weet niets van de onderliggende bank. Tijdens ontwikkeling wordt
 * UITSLUITEND MockBankingAdapter gebruikt (zie banking/mockAdapter.ts) —
 * nooit een echte bank-API, conform de harde eis in de opdracht.
 */

export type BankingCheckOutcome =
  | "pending" // nog geen (volledige) betaling waargenomen
  | "paid" // exact het gevraagde bedrag ontvangen, correct kenmerk
  | "underpaid" // te laag bedrag ontvangen
  | "overpaid" // te hoog bedrag ontvangen
  | "wrong_reference" // bedrag ontvangen maar met een ander/onherkenbaar betalingskenmerk — NOOIT automatisch koppelen
  | "duplicate" // dit betalingskenmerk is al eerder (elders) verwerkt
  | "cancelled" // de onderliggende bestelling is geannuleerd — adapter stopt met pollen
  | "expired"; // het betaalverzoek is verlopen voordat betaling binnenkwam

export interface BankingCheckResult {
  outcome: BankingCheckOutcome;
  /** Het daadwerkelijk waargenomen bedrag in centen, indien van toepassing (underpaid/overpaid/paid). */
  receivedAmountCents?: number;
  /** Ruwe, niet-geïnterpreteerde data van de adapter — alleen voor auditlogging, nooit voor logica gebruikt. */
  raw?: Record<string, unknown>;
}

export interface BankingAdapter {
  /**
   * Checkt of een betaling met het gegeven betalingskenmerk is binnengekomen.
   * Moet idempotent/side-effect-vrij zijn: herhaaldelijk aanroepen voor
   * dezelfde referentie mag nooit een dubbele registratie veroorzaken —
   * dat wordt door paymentService.ts bewaakt, niet door de adapter zelf.
   */
  checkPaymentStatus(params: {
    paymentReference: string;
    expectedAmountCents: number;
    expectedCurrency: string;
  }): Promise<BankingCheckResult>;
}
