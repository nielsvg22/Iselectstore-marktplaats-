/**
 * iSelectPay TEST — SEPA/EPC QR-code (sectie 5 van de opdracht).
 *
 * Volgt de officiële EPC069-12 "EPC QR Code" guidelines (European Payments
 * Council) voor een SEPA Credit Transfer: een platte-tekst payload met vaste
 * regelvolgorde, UTF-8, die door praktisch elke Nederlandse bank-app wordt
 * herkend ("Betaalverzoek"-achtige scan). Dit is bewust GEEN eigen verzonnen
 * formaat — zie https://www.europeanpaymentscouncil.eu/sites/default/files/kb/file/2021-01/EPC069-12%20v3.0%20Quick%20Response%20Code%20-%20Guidelines%20to%20Enable%20the%20Data%20Capture%20for%20the%20Initiation%20of%20a%20SCT_0.pdf
 */
import QRCode from "qrcode";

export interface EpcQrInput {
  beneficiaryName: string;
  beneficiaryIban: string;
  amountCents: number;
  currencyCode: string; // moet 'EUR' zijn — EPC QR ondersteunt officieel alleen EUR/SCT
  remittanceReference: string; // ons betalingskenmerk, als "structured remittance information"
  beneficiaryBic?: string; // optioneel sinds de BIC voor SEPA-landen niet meer verplicht is
}

/** Bouwt de exacte, regelgebonden EPC069-12-tekstpayload (versie 002, karakterset UTF-8, SCT). */
export function buildEpcQrPayload(input: EpcQrInput): string {
  if (input.currencyCode !== "EUR") {
    throw new Error(`EPC QR-codes ondersteunen uitsluitend EUR, niet ${input.currencyCode}.`);
  }
  const amount = (input.amountCents / 100).toFixed(2);
  const name = input.beneficiaryName.slice(0, 70);
  const reference = input.remittanceReference.slice(0, 35);

  // Exacte regelvolgorde per EPC069-12 — lege regels blijven leeg (niet weglaten,
  // de positie in de lijst bepaalt de betekenis, niet een key-value-structuur).
  const lines = [
    "BCD", // Service Tag
    "002", // Versie
    "1", // Tekencodering: 1 = UTF-8
    "SCT", // Identificatiecode (SEPA Credit Transfer)
    input.beneficiaryBic ?? "", // BIC (optioneel)
    name, // Naam begunstigde
    input.beneficiaryIban.replace(/\s+/g, ""), // IBAN, zonder spaties
    `EUR${amount}`, // Bedrag
    "", // Doel (purpose code) — niet gebruikt
    reference, // Gestructureerde referentie (ons betalingskenmerk)
    "", // Ongestructureerde referentie — niet gebruikt (we gebruiken de gestructureerde)
    "", // Beneficiary-to-originator informatie — niet gebruikt
  ];
  return lines.join("\n");
}

/** Genereert de QR-code als PNG-databuffer (voor direct gebruik in een <img>-tag of API-response). */
export async function generateEpcQrPngBuffer(input: EpcQrInput): Promise<Buffer> {
  const payload = buildEpcQrPayload(input);
  return QRCode.toBuffer(payload, { type: "png", errorCorrectionLevel: "M", margin: 2, width: 320 });
}

/** Genereert de QR-code als data-URL (handig om direct server-side in een React-component te renderen). */
export async function generateEpcQrDataUrl(input: EpcQrInput): Promise<string> {
  const payload = buildEpcQrPayload(input);
  return QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 2, width: 320 });
}
