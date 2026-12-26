/**
 * Mock banking-service (sectie 7 van de opdracht) — simuleert alle vereiste
 * scenario's zonder ooit een echte bank aan te roepen. Welk scenario wordt
 * afgespeeld, staat vast in de payment_request-rij (kolom mock_scenario,
 * door de tester gekozen bij het aanmaken van het testverzoek — zie
 * app/api/iselectpay/mock-pay/route.ts), zodat elk scenario deterministisch
 * en herhaalbaar is in plaats van willekeurig.
 *
 * "Vertraagde betaling" wordt gesimuleerd op basis van verstreken tijd sinds
 * aanmaak (niet op basis van hoe vaak er gepold is) — dat werkt consistent
 * ongeacht hoeveel processen/verzoeken er pollen.
 */
import type { BankingAdapter, BankingCheckResult } from "./types";

export type MockScenario =
  | "success"
  | "underpaid"
  | "overpaid"
  | "wrong_reference"
  | "duplicate"
  | "delayed"
  | "cancelled"
  | "expired"
  | "none"; // nog geen scenario gekozen / nog niet "betaald" door de tester

const DELAYED_SCENARIO_DELAY_MS = 20_000; // na 20s "komt de vertraagde betaling alsnog binnen"

export interface MockPaymentContext {
  scenario: MockScenario;
  createdAt: Date;
}

export class MockBankingAdapter implements BankingAdapter {
  constructor(private readonly resolveContext: (paymentReference: string) => Promise<MockPaymentContext | null>) {}

  async checkPaymentStatus(params: {
    paymentReference: string;
    expectedAmountCents: number;
    expectedCurrency: string;
  }): Promise<BankingCheckResult> {
    const context = await this.resolveContext(params.paymentReference);
    if (!context) {
      return { outcome: "pending", raw: { reason: "onbekend betalingskenmerk bij mock-adapter" } };
    }

    const { scenario, createdAt } = context;
    const elapsedMs = Date.now() - createdAt.getTime();

    switch (scenario) {
      case "none":
        return { outcome: "pending" };

      case "success":
        return {
          outcome: "paid",
          receivedAmountCents: params.expectedAmountCents,
          raw: { scenario, note: "Mock: volledige betaling direct ontvangen." },
        };

      case "underpaid":
        return {
          outcome: "underpaid",
          receivedAmountCents: Math.round(params.expectedAmountCents * 0.8),
          raw: { scenario, note: "Mock: 80% van het gevraagde bedrag ontvangen." },
        };

      case "overpaid":
        return {
          outcome: "overpaid",
          receivedAmountCents: Math.round(params.expectedAmountCents * 1.2),
          raw: { scenario, note: "Mock: 120% van het gevraagde bedrag ontvangen." },
        };

      case "wrong_reference":
        return {
          outcome: "wrong_reference",
          receivedAmountCents: params.expectedAmountCents,
          raw: { scenario, note: "Mock: bedrag klopt, maar betalingskenmerk komt niet overeen — vereist handmatige koppeling." },
        };

      case "duplicate":
        return {
          outcome: "duplicate",
          receivedAmountCents: params.expectedAmountCents,
          raw: { scenario, note: "Mock: dit betalingskenmerk is al eerder verwerkt." },
        };

      case "delayed":
        if (elapsedMs < DELAYED_SCENARIO_DELAY_MS) {
          return { outcome: "pending", raw: { scenario, elapsedMs, note: "Mock: vertraagde betaling, nog niet binnen." } };
        }
        return {
          outcome: "paid",
          receivedAmountCents: params.expectedAmountCents,
          raw: { scenario, elapsedMs, note: "Mock: vertraagde betaling alsnog ontvangen." },
        };

      case "cancelled":
        return { outcome: "cancelled", raw: { scenario, note: "Mock: onderliggende bestelling is geannuleerd." } };

      case "expired":
        return { outcome: "expired", raw: { scenario, note: "Mock: betaalverzoek is verlopen." } };

      default: {
        const _exhaustive: never = scenario;
        return _exhaustive;
      }
    }
  }
}
