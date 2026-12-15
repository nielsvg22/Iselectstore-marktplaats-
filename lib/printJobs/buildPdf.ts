// Bundelt factuur + verzendlabel in één PDF (elk hun eigen pagina), zodat
// het Windows-printprogramma maar één bestand hoeft te openen. De
// verzendlabel-pagina is voorlopig een placeholder — de echte PostNL-label
// (barcode + adresgegevens) komt pas zodra de PostNL-API-koppeling er is;
// zie het open punt daarover in de projectnotities.
import { PDFDocument, StandardFonts, rgb, degrees } from "pdf-lib";

export interface DummyOrderInput {
  orderNumber: string;
  customerName: string;
  customerAddress: string;
  items: { title: string; price: number }[];
  total: number;
}

export async function buildCombinedPdf(order: DummyOrderInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  // --- Pagina 1: factuur ---
  const invoicePage = pdf.addPage([595.28, 841.89]); // A4
  let y = 780;
  invoicePage.drawText("iSelectStore", { x: 50, y, size: 22, font: bold, color: rgb(0.12, 0.19, 0.29) });
  y -= 30;
  invoicePage.drawText(`Factuur — bestelling ${order.orderNumber}`, { x: 50, y, size: 14, font: bold });
  y -= 24;
  invoicePage.drawText(`Klant: ${order.customerName}`, { x: 50, y, size: 11, font });
  y -= 16;
  invoicePage.drawText(order.customerAddress, { x: 50, y, size: 11, font });
  y -= 36;

  invoicePage.drawText("Artikel", { x: 50, y, size: 10, font: bold });
  invoicePage.drawText("Prijs", { x: 480, y, size: 10, font: bold });
  y -= 14;
  invoicePage.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
  y -= 18;

  for (const item of order.items) {
    invoicePage.drawText(item.title, { x: 50, y, size: 10, font });
    invoicePage.drawText(`€${item.price.toFixed(2)}`, { x: 480, y, size: 10, font });
    y -= 18;
  }

  y -= 10;
  invoicePage.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.5, color: rgb(0.8, 0.8, 0.8) });
  y -= 20;
  invoicePage.drawText("Totaal", { x: 50, y, size: 12, font: bold });
  invoicePage.drawText(`€${order.total.toFixed(2)}`, { x: 480, y, size: 12, font: bold });

  // --- Pagina 2: verzendlabel (placeholder) ---
  const labelPage = pdf.addPage([283.46, 425.2]); // ~A6, gangbaar labelformaat
  // Bevestigd door Twan (2026-12-15): het label kwam een kwartslag verkeerd
  // uit de labelprinter — de content hieronder blijft in dezelfde
  // staande coördinaten getekend, alleen de pagina zelf krijgt een
  // /Rotate-vlag mee zodat de printer 'm 90° gedraaid uitvoert.
  labelPage.setRotation(degrees(90));
  labelPage.drawRectangle({ x: 10, y: 10, width: 263.46, height: 405.2, borderWidth: 1, borderColor: rgb(0, 0, 0) });
  labelPage.drawText("TEST-LABEL", { x: 30, y: 390, size: 16, font: bold });
  labelPage.drawText("(placeholder — nog geen PostNL-koppeling)", { x: 30, y: 370, size: 8, font });
  labelPage.drawText(order.customerName, { x: 30, y: 320, size: 12, font: bold });
  labelPage.drawText(order.customerAddress, { x: 30, y: 300, size: 11, font });
  labelPage.drawText(`Order: ${order.orderNumber}`, { x: 30, y: 250, size: 10, font });
  labelPage.drawRectangle({ x: 30, y: 60, width: 200, height: 50, color: rgb(0.1, 0.1, 0.1) });
  labelPage.drawText("|||  BARCODE  |||", { x: 55, y: 80, size: 12, font: bold, color: rgb(1, 1, 1) });

  return pdf.save();
}
