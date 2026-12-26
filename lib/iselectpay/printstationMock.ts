/**
 * iSelectPay TEST — gesimuleerde Printstation/PostNL-koppeling (sectie 8).
 *
 * Raakt NOOIT de bestaande productie-Printstation-tabellen
 * (printstation_paid_orders / printstation_order_jobs in lib/printMobile/production.ts)
 * en roept NOOIT een echte PostNL-endpoint (sandbox of productie) aan. Zodra
 * een iSelectPay-order betaald is, wordt uitsluitend een rij in de eigen,
 * geïsoleerde testtabel iselectpay_mock_shipment geregistreerd en kan een
 * volledig fictief labelbeeld worden gegenereerd.
 */
import { randomBytes } from "node:crypto";
import { iselectPayQuery, logIselectPayAudit } from "./db";

export interface MockShipment {
  id: string;
  payment_request_id: string;
  shop_domain: string;
  order_id: string;
  mock_tracking_code: string;
  status: "ready_for_label" | "label_created";
  created_at: string;
}

function generateMockTrackingCode(): string {
  return `3STEST${randomBytes(5).toString("hex").toUpperCase()}NL`;
}

/** Wordt aangeroepen direct nadat een betaalverzoek succesvol als 'paid' is gemarkeerd. */
export async function registerMockShipment(params: { paymentRequestId: string; shopDomain: string; orderId: string }): Promise<MockShipment> {
  const trackingCode = generateMockTrackingCode();
  const rows = await iselectPayQuery<MockShipment>(
    `INSERT INTO iselectpay_mock_shipment (payment_request_id, shop_domain, order_id, mock_tracking_code)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (payment_request_id) DO NOTHING
     RETURNING *`,
    [params.paymentRequestId, params.shopDomain, params.orderId, trackingCode]
  );
  const shipment =
    rows[0] ??
    (await iselectPayQuery<MockShipment>(`SELECT * FROM iselectpay_mock_shipment WHERE payment_request_id = $1`, [params.paymentRequestId]))[0];

  await logIselectPayAudit({
    paymentRequestId: params.paymentRequestId,
    shopDomain: params.shopDomain,
    action: "register_mock_shipment",
    result: "ok",
    message: `Fictieve Printstation-zending klaargezet (mock tracking: ${shipment.mock_tracking_code}). Geen echte PostNL-aanmelding.`,
  });

  return shipment;
}

export async function getMockShipment(paymentRequestId: string): Promise<MockShipment | null> {
  const rows = await iselectPayQuery<MockShipment>(`SELECT * FROM iselectpay_mock_shipment WHERE payment_request_id = $1`, [paymentRequestId]);
  return rows[0] ?? null;
}

/** Genereert een puur fictief labelbeeld (SVG) — nooit een echt PostNL-label, nooit een echte barcode. */
export function generateMockLabelSvg(params: { orderName: string; trackingCode: string; beneficiaryName: string }): string {
  const bars = Array.from({ length: 40 }, (_, i) => {
    const w = 2 + ((i * 7) % 5);
    const x = 20 + i * 6;
    return `<rect x="${x}" y="110" width="${w}" height="60" fill="#111"/>`;
  }).join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260" viewBox="0 0 400 260">
    <rect width="400" height="260" fill="#fff" stroke="#111" stroke-width="2"/>
    <text x="20" y="30" font-family="monospace" font-size="18" font-weight="bold">iSelectPay — FICTIEF TESTLABEL</text>
    <text x="20" y="52" font-family="monospace" font-size="12" fill="#b91c1c">NIET VOOR ECHTE VERZENDING — GEEN ECHTE POSTNL-ZENDING</text>
    <line x1="20" y1="62" x2="380" y2="62" stroke="#111"/>
    <text x="20" y="84" font-family="monospace" font-size="13">Bestelling: ${params.orderName}</text>
    <text x="20" y="100" font-family="monospace" font-size="13">Afzender (fictief): ${params.beneficiaryName}</text>
    ${bars}
    <text x="20" y="195" font-family="monospace" font-size="12">Mock tracking: ${params.trackingCode}</text>
    <text x="20" y="215" font-family="monospace" font-size="10" fill="#6b7280">Gegenereerd door iSelectPay-testomgeving, geen productiegegevens.</text>
  </svg>`;
}
