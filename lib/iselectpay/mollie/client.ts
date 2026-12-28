/**
 * iSelectPay TEST — Mollie-client (echte iDEAL, uitsluitend testmodus).
 *
 * Mollie is een vergunninghoudende betaalinstelling (PSP) en mag dus
 * daadwerkelijk iDEAL-betalingen aanbieden — in tegenstelling tot
 * MockBankingAdapter wordt hier echt naar een bank doorverwezen. Gebruikt
 * UITSLUITEND de Mollie-TESTAPI-sleutel (begint met test_...); er wordt
 * nooit een live-sleutel geaccepteerd.
 */
import { assertTestModeEnabled } from "../guard";

const MOLLIE_API_BASE = "https://api.mollie.com/v2";

export interface MolliePayment {
  id: string;
  status: "open" | "canceled" | "pending" | "authorized" | "expired" | "failed" | "paid";
  amount: { currency: string; value: string };
  metadata: { paymentReference?: string } | null;
  _links: { checkout?: { href: string } };
}

function getApiKey(): string {
  assertTestModeEnabled();
  const key = process.env.ISELECTPAY_MOLLIE_TEST_API_KEY;
  if (!key) throw new Error("iSelectPay: ISELECTPAY_MOLLIE_TEST_API_KEY is niet ingesteld.");
  if (!key.startsWith("test_")) {
    throw new Error("iSelectPay: alleen een Mollie-TEST-API-sleutel (test_...) is toegestaan in deze testomgeving.");
  }
  return key;
}

async function mollieRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${MOLLIE_API_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${getApiKey()}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(`Mollie-fout (${res.status}): ${body?.detail ?? JSON.stringify(body)}`);
  }
  return body as T;
}

export async function createMolliePayment(params: {
  amountCents: number;
  currencyCode: string;
  description: string;
  paymentReference: string;
  redirectUrl: string;
  webhookUrl: string;
}): Promise<MolliePayment> {
  if (params.currencyCode !== "EUR") throw new Error("Mollie-iDEAL ondersteunt uitsluitend EUR.");
  return mollieRequest<MolliePayment>("/payments", {
    method: "POST",
    body: JSON.stringify({
      amount: { currency: "EUR", value: (params.amountCents / 100).toFixed(2) },
      description: params.description,
      redirectUrl: params.redirectUrl,
      webhookUrl: params.webhookUrl,
      method: "ideal",
      metadata: { paymentReference: params.paymentReference },
    }),
  });
}

export async function getMolliePayment(paymentId: string): Promise<MolliePayment> {
  return mollieRequest<MolliePayment>(`/payments/${encodeURIComponent(paymentId)}`);
}
