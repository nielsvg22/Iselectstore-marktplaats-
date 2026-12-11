import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument } from "pdf-lib";

export const MARGIN_NOTICE =
  "De bijzondere regeling gebruikte goederen is van toepassing, verkoop betreft een marge artikel.";

export interface InvoiceDetails {
  number: string;
  orderName: string;
  issuedAt: Date;
  currency: string;
  seller: string[];
  buyer: string[];
  items: { title: string; quantity: number; total: string }[];
  discount: string;
  shipping: string;
  total: string;
}

export async function buildMarginInvoice(invoice: InvoiceDetails): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const width = 1190;
  const height = 1684;
  const margin = 96;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const amount = new Intl.NumberFormat("nl-NL", { style: "currency", currency: invoice.currency });
  let y = margin;
  function resetPage() {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#1f3049";
    y = margin;
  }
  async function addPage() {
    const page = pdf.addPage([595, 842]);
    const image = await pdf.embedPng(canvas.toBuffer("image/png"));
    page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  async function paragraph(text: string, size = 27) {
    ctx.font = `${size}px sans-serif`;
    let line = "";
    async function draw(value: string) {
      if (y + size > height - margin) {
        await addPage();
        resetPage();
      }
      ctx.fillText(value, margin, y + size);
      y += size + 12;
    }
    for (const word of text.split(/\s+/)) {
      if (ctx.measureText(`${line} ${word}`).width > width - margin * 2 && line) {
        await draw(line);
        line = "";
      }
      line = line ? `${line} ${word}` : word;
    }
    await draw(line);
  }

  resetPage();
  await paragraph("iSelectStore", 50);
  await paragraph(`Proeffactuur ${invoice.number}`, 38);
  await paragraph(`Bestelling ${invoice.orderName} · ${invoice.issuedAt.toLocaleDateString("nl-NL", { timeZone: "Europe/Amsterdam" })}`);
  y += 28;
  for (const value of invoice.seller) await paragraph(value);
  y += 28;
  await paragraph("Factuur aan", 32);
  for (const value of invoice.buyer) await paragraph(value);
  y += 28;
  await paragraph("Artikelen", 32);
  for (const item of invoice.items) {
    await paragraph(`${item.quantity} × ${item.title} — ${amount.format(Number(item.total))}`);
  }
  y += 24;
  if (Number(invoice.discount) > 0) await paragraph(`Korting  −${amount.format(Number(invoice.discount))}`);
  await paragraph(`Verzending  ${amount.format(Number(invoice.shipping))}`);
  await paragraph(`Totaal betaald  ${amount.format(Number(invoice.total))}`, 36);
  y += 22;
  await paragraph("TESTDOCUMENT — niet voor de boekhouding", 30);
  await paragraph(MARGIN_NOTICE);
  await paragraph("Bijzondere regeling - gebruikte goederen");
  await addPage();

  return pdf.save();
}
