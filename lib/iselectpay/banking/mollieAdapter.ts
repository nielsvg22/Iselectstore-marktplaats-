/**
 * iSelectPay TEST — echte iDEAL-adapter via Mollie (testmodus).
 * Past in hetzelfde BankingAdapter-contract als MockBankingAdapter
 * (lib/iselectpay/banking/mockAdapter.ts), zodat paymentService.ts niet
 * hoeft te weten welke bank-backend actief is.
 */
import { getMolliePayment } from "../mollie/client";
import type { BankingAdapter, BankingCheckResult } from "./types";

function mapMollieStatus(status: string): BankingCheckResult["outcome"] {
  switch (status) {
    case "paid":
      return "paid";
    case "expired":
      return "expired";
    case "canceled":
    case "failed":
      return "cancelled";
    case "open":
    case "pending":
    case "authorized":
    default:
      return "pending";
  }
}

export class MollieBankingAdapter implements BankingAdapter {
  constructor(private readonly resolveMolliePaymentId: (paymentReference: string) => Promise<string | null>) {}

  async checkPaymentStatus(params: {
    paymentReference: string;
    expectedAmountCents: number;
    expectedCurrency: string;
  }): Promise<BankingCheckResult> {
    const mollieId = await this.resolveMolliePaymentId(params.paymentReference);
    if (!mollieId) return { outcome: "pending", raw: { reason: "nog geen Mollie-betaling aangemaakt" } };

    const payment = await getMolliePayment(mollieId);
    const outcome = mapMollieStatus(payment.status);
    const receivedAmountCents = payment.status === "paid" ? Math.round(Number(payment.amount.value) * 100) : undefined;

    return { outcome, receivedAmountCents, raw: { mollieId, mollieStatus: payment.status } };
  }
}
