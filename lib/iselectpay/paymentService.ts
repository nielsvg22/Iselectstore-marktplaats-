/**
 * iSelectPay TEST — centrale betaalflow-service.
 *
 * Verantwoordelijk voor: betaalverzoek aanmaken (idempotent), de mock-bank
 * pollen, en pas na volledige controle (bedrag + valuta + betalingskenmerk +
 * daadwerkelijke ontvangst) de Shopify-order atomisch en idempotent als
 * betaald markeren (sectie 7 + 9 van de opdracht).
 */
import { randomUUID, randomBytes } from "node:crypto";
import { assertAllowedStoreDomain, assertTestModeEnabled, ISELECTPAY_ALLOWED_STORE_DOMAIN } from "./guard";
import { ensureIselectPaySchema, iselectPayQuery, logIselectPayAudit, withIselectPayTransaction } from "./db";
import { createManualPayment, getOrder } from "./shopifyClient";
import { MockBankingAdapter, type MockScenario } from "./banking/mockAdapter";
import { MollieBankingAdapter } from "./banking/mollieAdapter";
import { createMolliePayment } from "./mollie/client";
import type { BankingAdapter } from "./banking/types";
import { registerMockShipment } from "./printstationMock";

export function isMollieMode(): boolean {
  return process.env.ISELECTPAY_BANKING_MODE === "mollie_test";
}

const EXPIRY_MINUTES = 30;

// Fictieve testgegevens — NOOIT een echt bankrekeningnummer. Bewust als
// ongeldige/duidelijk-test-IBAN opgezet zodat niemand deze ooit per ongeluk
// voor een echte overschrijving gebruikt.
const TEST_BENEFICIARY_NAME = "iSelectStore (TEST)";
const TEST_BENEFICIARY_IBAN = "NL00TEST0123456789";

export interface PaymentRequestRow {
  id: string;
  shop_domain: string;
  order_id: string;
  order_name: string;
  amount_cents: number;
  currency_code: string;
  payment_reference: string;
  beneficiary_name: string;
  beneficiary_iban: string;
  status: string;
  received_amount_cents: number | null;
  mock_scenario: MockScenario | null;
  customer_email: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
  idempotency_key: string;
  mollie_payment_id: string | null;
  mollie_checkout_url: string | null;
}

function generatePaymentReference(orderName: string): string {
  const safe = orderName.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toUpperCase();
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `ISP-${safe || "ORDER"}-${suffix}`;
}

export class IselectPayError extends Error {
  constructor(message: string, public code: string) {
    super(message);
    this.name = "IselectPayError";
  }
}

/**
 * Maakt een betaalverzoek aan voor een Shopify-order — idempotent op
 * (shop_domain, order_id): een herhaalde aanroep voor dezelfde order geeft
 * het bestaande, nog openstaande betaalverzoek terug in plaats van een
 * tweede aan te maken.
 */
export async function createPaymentRequest(params: {
  shopDomain: string;
  orderGid: string;
  customerEmail?: string | null;
}): Promise<PaymentRequestRow> {
  assertAllowedStoreDomain(params.shopDomain);
  await ensureIselectPaySchema();

  const order = await getOrder(params.orderGid);
  if (!order.paymentGatewayNames.some((name) => name.toLowerCase().includes("iselectpay"))) {
    throw new IselectPayError(`Order ${order.name} gebruikt geen iSelectPay als betaalmethode.`, "not_iselectpay_order");
  }
  const amountCents = Math.round(Number(order.totalPriceSet.shopMoney.amount) * 100);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new IselectPayError(`Ongeldig orderbedrag: ${order.totalPriceSet.shopMoney.amount}`, "invalid_amount");
  }

  const existing = await iselectPayQuery<PaymentRequestRow>(
    `SELECT * FROM iselectpay_payment_request WHERE shop_domain = $1 AND order_id = $2`,
    [params.shopDomain, order.legacyResourceId]
  );
  if (existing[0]) {
    await logIselectPayAudit({
      paymentRequestId: existing[0].id,
      shopDomain: params.shopDomain,
      action: "create_payment_request",
      result: "info",
      message: "Bestaand, nog openstaand betaalverzoek hergebruikt (idempotent).",
    });
    return existing[0];
  }

  const paymentReference = generatePaymentReference(order.name);
  const idempotencyKey = randomUUID();
  const expiresAt = new Date(Date.now() + EXPIRY_MINUTES * 60 * 1000);

  const rows = await iselectPayQuery<PaymentRequestRow>(
    `INSERT INTO iselectpay_payment_request
       (shop_domain, order_id, order_name, amount_cents, currency_code, payment_reference,
        beneficiary_name, beneficiary_iban, status, mock_scenario, customer_email, expires_at, idempotency_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'open','none',$9,$10,$11)
     ON CONFLICT (shop_domain, order_id) DO NOTHING
     RETURNING *`,
    [
      params.shopDomain,
      order.legacyResourceId,
      order.name,
      amountCents,
      order.totalPriceSet.shopMoney.currencyCode,
      paymentReference,
      TEST_BENEFICIARY_NAME,
      TEST_BENEFICIARY_IBAN,
      params.customerEmail ?? order.customer?.email ?? null,
      expiresAt.toISOString(),
      idempotencyKey,
    ]
  );

  // Race: een andere gelijktijdige aanroep won de ON CONFLICT — haal die rij alsnog op.
  const row =
    rows[0] ??
    (
      await iselectPayQuery<PaymentRequestRow>(
        `SELECT * FROM iselectpay_payment_request WHERE shop_domain = $1 AND order_id = $2`,
        [params.shopDomain, order.legacyResourceId]
      )
    )[0];

  await logIselectPayAudit({
    paymentRequestId: row.id,
    shopDomain: params.shopDomain,
    action: "create_payment_request",
    result: "ok",
    message: `Betaalverzoek aangemaakt: ${row.payment_reference}, €${(row.amount_cents / 100).toFixed(2)}.`,
  });

  return row;
}

export async function setMockScenario(paymentReference: string, scenario: MockScenario): Promise<void> {
  assertTestModeEnabled();
  const rows = await iselectPayQuery<PaymentRequestRow>(
    `UPDATE iselectpay_payment_request SET mock_scenario = $2, updated_at = now()
     WHERE payment_reference = $1 AND status IN ('open','pending') RETURNING id, shop_domain`,
    [paymentReference, scenario]
  );
  if (!rows[0]) {
    throw new IselectPayError(`Betaalverzoek ${paymentReference} niet gevonden of niet meer open.`, "not_found_or_closed");
  }
  await logIselectPayAudit({
    paymentRequestId: rows[0].id,
    shopDomain: rows[0].shop_domain,
    action: "set_mock_scenario",
    result: "info",
    message: `Testscenario ingesteld op "${scenario}".`,
  });
}

function defaultBankingAdapter(): BankingAdapter {
  if (isMollieMode()) {
    return new MollieBankingAdapter(async (paymentReference) => {
      const rows = await iselectPayQuery<{ mollie_payment_id: string | null }>(
        `SELECT mollie_payment_id FROM iselectpay_payment_request WHERE payment_reference = $1`,
        [paymentReference]
      );
      return rows[0]?.mollie_payment_id ?? null;
    });
  }
  return new MockBankingAdapter(async (paymentReference) => {
    const rows = await iselectPayQuery<{ mock_scenario: MockScenario | null; created_at: string }>(
      `SELECT mock_scenario, created_at FROM iselectpay_payment_request WHERE payment_reference = $1`,
      [paymentReference]
    );
    if (!rows[0]) return null;
    return { scenario: rows[0].mock_scenario ?? "none", createdAt: new Date(rows[0].created_at) };
  });
}

/**
 * Maakt (indien nog niet gedaan) de bijbehorende Mollie-iDEAL-betaling aan
 * voor een bestaand betaalverzoek en geeft de checkout-URL terug waar de
 * klant naartoe moet worden gestuurd (vóór de Shopify-bevestigingspagina —
 * zie de Post-Purchase-extensie). Idempotent: een tweede aanroep geeft de
 * al bestaande checkout-URL terug in plaats van een dubbele Mollie-betaling
 * aan te maken.
 */
export async function ensureMolliePayment(paymentReference: string, redirectUrl: string, webhookUrl: string): Promise<{ checkoutUrl: string }> {
  assertTestModeEnabled();
  if (!isMollieMode()) throw new IselectPayError("Mollie-modus is niet ingeschakeld (ISELECTPAY_BANKING_MODE != mollie_test).", "mollie_disabled");

  const request = await getPaymentRequest(paymentReference);
  if (!request) throw new IselectPayError(`Betaalverzoek ${paymentReference} niet gevonden.`, "not_found");
  assertAllowedStoreDomain(request.shop_domain);

  if (request.mollie_checkout_url) {
    return { checkoutUrl: request.mollie_checkout_url };
  }

  const payment = await createMolliePayment({
    amountCents: request.amount_cents,
    currencyCode: request.currency_code,
    description: `iSelectStore testorder ${request.order_name}`,
    paymentReference: request.payment_reference,
    redirectUrl,
    webhookUrl,
  });

  const checkoutUrl = payment._links.checkout?.href;
  if (!checkoutUrl) throw new IselectPayError("Mollie gaf geen checkout-URL terug.", "mollie_no_checkout_url");

  await iselectPayQuery(
    `UPDATE iselectpay_payment_request SET mollie_payment_id = $2, mollie_checkout_url = $3, status = 'pending', updated_at = now() WHERE id = $1`,
    [request.id, payment.id, checkoutUrl]
  );
  await logIselectPayAudit({
    paymentRequestId: request.id,
    shopDomain: request.shop_domain,
    action: "mollie_payment_created",
    result: "ok",
    message: `Mollie-testbetaling aangemaakt (id ${payment.id}).`,
  });

  return { checkoutUrl };
}

export interface CheckResult {
  status: PaymentRequestRow["status"];
  message: string;
}

/**
 * Pollt de (mock-)bank voor één betaalverzoek en verwerkt het resultaat.
 * Idempotent en race-safe: de "paid"-transitie gebeurt binnen een
 * transactie met SELECT ... FOR UPDATE, dus twee gelijktijdige pollers
 * voor dezelfde order kunnen de Shopify-mutatie nooit allebei uitvoeren.
 */
export async function checkAndProcessPayment(
  paymentReference: string,
  adapter: BankingAdapter = defaultBankingAdapter()
): Promise<CheckResult> {
  assertTestModeEnabled();

  const existing = await iselectPayQuery<PaymentRequestRow>(
    `SELECT * FROM iselectpay_payment_request WHERE payment_reference = $1`,
    [paymentReference]
  );
  const current = existing[0];
  if (!current) throw new IselectPayError(`Betaalverzoek ${paymentReference} niet gevonden.`, "not_found");
  assertAllowedStoreDomain(current.shop_domain);

  // Terminale statussen: nooit opnieuw verwerken.
  if (["paid", "cancelled", "expired", "duplicate"].includes(current.status)) {
    return { status: current.status as PaymentRequestRow["status"], message: "Betaalverzoek is al afgerond — geen actie ondernomen." };
  }

  if (new Date(current.expires_at).getTime() < Date.now()) {
    await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = 'expired', updated_at = now() WHERE id = $1`, [current.id]);
    await logIselectPayAudit({ paymentRequestId: current.id, shopDomain: current.shop_domain, action: "check_payment", result: "info", message: "Betaalverzoek verlopen." });
    return { status: "expired", message: "Betaalverzoek is verlopen voordat betaling werd waargenomen." };
  }

  const check = await adapter.checkPaymentStatus({
    paymentReference,
    expectedAmountCents: current.amount_cents,
    expectedCurrency: current.currency_code,
  });

  switch (check.outcome) {
    case "pending": {
      if (current.status === "open") {
        await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = 'pending', updated_at = now() WHERE id = $1`, [current.id]);
      }
      return { status: "pending", message: "Nog geen (volledige) betaling waargenomen." };
    }

    case "underpaid":
    case "overpaid": {
      await iselectPayQuery(
        `UPDATE iselectpay_payment_request SET status = $2, received_amount_cents = $3, updated_at = now() WHERE id = $1`,
        [current.id, check.outcome, check.receivedAmountCents ?? null]
      );
      await logIselectPayAudit({
        paymentRequestId: current.id,
        shopDomain: current.shop_domain,
        action: "check_payment",
        result: "info",
        message: `${check.outcome === "underpaid" ? "Te weinig" : "Te veel"} ontvangen: €${((check.receivedAmountCents ?? 0) / 100).toFixed(2)} i.p.v. €${(current.amount_cents / 100).toFixed(2)}. Vereist handmatige beoordeling — order NIET automatisch als betaald gemarkeerd.`,
      });
      return { status: check.outcome, message: "Afwijkend bedrag ontvangen — vereist handmatige beoordeling, order is niet gemarkeerd als betaald." };
    }

    case "wrong_reference": {
      await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = 'failed', updated_at = now() WHERE id = $1`, [current.id]);
      await logIselectPayAudit({
        paymentRequestId: current.id,
        shopDomain: current.shop_domain,
        action: "check_payment",
        result: "error",
        message: "Bedrag ontvangen maar betalingskenmerk kwam niet overeen — vereist handmatige koppeling. Order NIET automatisch als betaald gemarkeerd.",
      });
      return { status: "failed", message: "Onjuist betalingskenmerk — vereist handmatige koppeling." };
    }

    case "duplicate": {
      await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = 'duplicate', updated_at = now() WHERE id = $1`, [current.id]);
      await logIselectPayAudit({ paymentRequestId: current.id, shopDomain: current.shop_domain, action: "check_payment", result: "error", message: "Dubbele betaling gedetecteerd." });
      return { status: "duplicate", message: "Dubbele betaling gedetecteerd — vereist handmatige beoordeling." };
    }

    case "cancelled": {
      await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = 'cancelled', updated_at = now() WHERE id = $1`, [current.id]);
      await logIselectPayAudit({ paymentRequestId: current.id, shopDomain: current.shop_domain, action: "check_payment", result: "info", message: "Onderliggende bestelling geannuleerd." });
      return { status: "cancelled", message: "Bestelling is geannuleerd — betaalverzoek gestopt." };
    }

    case "expired": {
      await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = 'expired', updated_at = now() WHERE id = $1`, [current.id]);
      await logIselectPayAudit({ paymentRequestId: current.id, shopDomain: current.shop_domain, action: "check_payment", result: "info", message: "Betaalverzoek verlopen (mock)." });
      return { status: "expired", message: "Betaalverzoek is verlopen." };
    }

    case "paid": {
      return markAsPaidIdempotently(current, check.receivedAmountCents ?? current.amount_cents);
    }

    default: {
      const _exhaustive: never = check.outcome;
      return _exhaustive;
    }
  }
}

async function markAsPaidIdempotently(request: PaymentRequestRow, receivedAmountCents: number): Promise<CheckResult> {
  // Extra, onafhankelijke controle — nooit alleen op de adapter vertrouwen
  // ("Zet een bestelling pas op betaald nadat het bedrag, de valuta, het
  // betalingskenmerk en de daadwerkelijke ontvangst gecontroleerd zijn").
  if (receivedAmountCents !== request.amount_cents) {
    await logIselectPayAudit({
      paymentRequestId: request.id,
      shopDomain: request.shop_domain,
      action: "mark_paid",
      result: "error",
      message: `Adapter meldde 'paid' maar bedrag klopt niet exact (ontvangen €${(receivedAmountCents / 100).toFixed(2)} vs verwacht €${(request.amount_cents / 100).toFixed(2)}) — als afwijkend bedrag behandeld, NIET als betaald gemarkeerd.`,
    });
    const status = receivedAmountCents < request.amount_cents ? "underpaid" : "overpaid";
    await iselectPayQuery(`UPDATE iselectpay_payment_request SET status = $2, received_amount_cents = $3, updated_at = now() WHERE id = $1`, [
      request.id,
      status,
      receivedAmountCents,
    ]);
    return { status, message: "Bedrag kwam niet exact overeen — order niet automatisch als betaald gemarkeerd." };
  }

  return withIselectPayTransaction(async (client) => {
    const locked = await client.query<PaymentRequestRow>(
      `SELECT * FROM iselectpay_payment_request WHERE id = $1 FOR UPDATE`,
      [request.id]
    );
    const row = locked.rows[0];
    if (!row) throw new IselectPayError("Betaalverzoek verdwenen tijdens verwerking.", "not_found");

    if (row.status === "paid") {
      return { status: "paid" as const, message: "Al eerder als betaald verwerkt (idempotent, geen dubbele Shopify-aanroep)." };
    }
    if (["cancelled", "expired", "duplicate"].includes(row.status)) {
      return { status: row.status as PaymentRequestRow["status"], message: "Betaalverzoek is inmiddels afgesloten — geen Shopify-aanroep uitgevoerd." };
    }

    assertAllowedStoreDomain(row.shop_domain);
    const orderGid = row.order_id.startsWith("gid://") ? row.order_id : `gid://shopify/Order/${row.order_id}`;

    const result = await createManualPayment(orderGid, (receivedAmountCents / 100).toFixed(2), row.currency_code, new Date().toISOString());

    await client.query(
      `UPDATE iselectpay_payment_request SET status = 'paid', received_amount_cents = $2, paid_at = now(), updated_at = now() WHERE id = $1`,
      [row.id, receivedAmountCents]
    );
    await client.query(
      `INSERT INTO iselectpay_audit_log (payment_request_id, shop_domain, action, result, message) VALUES ($1,$2,'mark_paid','ok',$3)`,
      [row.id, row.shop_domain, `Order gemarkeerd als betaald via Shopify (financialStatus: ${result.financialStatus}).`]
    );

    // Printstation-mock: fictieve zending klaarzetten (sectie 8) — geen echte PostNL-aanroep.
    await registerMockShipment({ paymentRequestId: row.id, shopDomain: row.shop_domain, orderId: row.order_id }).catch((err) => {
      void client.query(
        `INSERT INTO iselectpay_audit_log (payment_request_id, shop_domain, action, result, message) VALUES ($1,$2,'register_mock_shipment','error',$3)`,
        [row.id, row.shop_domain, err instanceof Error ? err.message : "Onbekende fout bij registreren mock-zending."]
      );
    });

    return { status: "paid" as const, message: "Order succesvol als betaald gemarkeerd." };
  });
}

export async function getPaymentRequest(paymentReference: string): Promise<PaymentRequestRow | null> {
  const rows = await iselectPayQuery<PaymentRequestRow>(`SELECT * FROM iselectpay_payment_request WHERE payment_reference = $1`, [paymentReference]);
  return rows[0] ?? null;
}

export { ISELECTPAY_ALLOWED_STORE_DOMAIN };
