import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { PDFDocument, PDFName, PDFString } from "pdf-lib";

const assets = join(process.cwd(), "lib/invoices/assets");
let fontsReady = false;

const termsUrl = "https://iselectstore.nl/pages/algemene-voorwaarden";

export const MARGIN_NOTICE =
  "De bijzondere regeling gebruikte goederen is van toepassing, verkoop betreft een marge artikel.";

export interface InvoiceDetails {
  number: string;
  orderName: string;
  issuedAt: Date;
  orderedAt?: Date;
  paymentMethod?: string;
  currency: string;
  seller: string[];
  buyer: string[];
  items: { title: string; quantity: number; total: string; warrantyMonths?: number }[];
  discount: string;
  shipping: string;
  total: string;
  /** Btw-bedrag in centen, alleen voor btw-artikelen (Shopify's eigen
   * "Reken belasting over dit product"-schakelaar); undefined/0 = margeartikel. */
  vatAmountCents?: number;
}

export interface BuiltInvoice {
  pdf: Uint8Array;
  /** PNG of page 1, so the Admin UI extension can show a preview without an iframe/PDF viewer. */
  previewPng: Buffer;
}

export async function buildMarginInvoice(invoice: InvoiceDetails): Promise<BuiltInvoice> {
  if (!fontsReady) {
    const regular = GlobalFonts.registerFromPath(join(assets, "Poppins-Regular.ttf"), "iSelect Poppins");
    const bold = GlobalFonts.registerFromPath(join(assets, "Poppins-Bold.ttf"), "iSelect Poppins");
    if (!regular || !bold) throw new Error("Invoice font assets could not be loaded.");
    fontsReady = true;
  }
  const logo = await loadImage(await readFile(join(assets, "iselectstore-logo.png")));
  const pdf = await PDFDocument.create();
  const width = 1190;
  const height = 1684;
  const left = 96;
  const right = width - left;
  const middle = 662;
  const quantityColumn = 840;
  const footer = height - 90;
  const navy = "#1f3049";
  const coral = "#f9858b";
  const line = "#dce3eb";
  const soft = "#fff1f2";
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const amount = new Intl.NumberFormat("nl-NL", { style: "currency", currency: invoice.currency });
  const date = new Intl.DateTimeFormat("nl-NL", { dateStyle: "long", timeZone: "Europe/Amsterdam" });
  let y = left;
  let pageNumber = 0;
  let previewPng: Buffer | undefined;

  function font(size: number, bold = false) {
    ctx.font = `${bold ? "bold " : ""}${size}px "iSelect Poppins", sans-serif`;
  }

  function text(value: string, x: number, top: number, size = 25, bold = false, align: "left" | "right" | "center" = "left") {
    font(size, bold);
    ctx.fillStyle = navy;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.fillText(value, x, top);
  }

  function rule(x: number, top: number, end = right, color = line) {
    ctx.fillStyle = color;
    ctx.fillRect(x, top, end - x, 2);
  }

  function wrap(value: string, size: number, span: number): string[] {
    font(size);
    const lines: string[] = [];
    let current = "";
    for (const word of value.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width > span && current) {
        lines.push(current);
        current = "";
      }
      if (ctx.measureText(word).width > span) {
        for (const char of word) {
          if (current && ctx.measureText(current + char).width > span) {
            lines.push(current);
            current = "";
          }
          current += char;
        }
      } else {
        current = current ? `${current} ${word}` : word;
      }
    }
    return [...lines, current];
  }

  function startPage() {
    pageNumber++;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(logo, left, 69, 450, 450 * logo.height / logo.width);
    if (pageNumber > 1) rule(left, 177, right, coral);
    y = 211;
  }

  async function addPage() {
    rule(left, footer);
    const termsLabel = "Algemene voorwaarden · iselectstore.nl/pages/algemene-voorwaarden";
    text(termsLabel, left, footer + 18, 19);
    const termsWidth = ctx.measureText(termsLabel).width;
    text(`${pageNumber}`, right, footer + 18, 19, false, "right");
    const pngBuffer = canvas.toBuffer("image/png");
    if (pageNumber === 1) previewPng = pngBuffer;
    const page = pdf.addPage([595, 842]);
    const image = await pdf.embedPng(pngBuffer);
    page.drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
    page.node.addAnnot(pdf.context.register(pdf.context.obj({
      Type: "Annot", Subtype: "Link", Border: [0, 0, 0],
      Rect: [left / 2, (height - footer - 43) / 2, (left + termsWidth) / 2, (height - footer - 14) / 2],
      A: { S: PDFName.of("URI"), URI: PDFString.of(termsUrl) },
    })));
  }

  function address(lines: string[], x: number, top: number, span: number) {
    for (const [index, value] of lines.entries()) {
      for (const row of wrap(value, 23, span)) {
        text(row, x, top, 23, index === 0);
        top += 30;
      }
    }
    return top;
  }

  function tableHeader() {
    ctx.fillStyle = soft;
    ctx.fillRect(left, y, right - left, 53);
    rule(left, y, right, coral);
    text("Product", left + 17, y + 13, 25, true);
    text("Aantal", quantityColumn, y + 13, 25, true, "center");
    text("Totaal", right - 17, y + 13, 25, true, "right");
    y += 53;
  }

  startPage();
  const sellerBottom = address(invoice.seller, middle, 68, right - middle);
  rule(left, Math.max(177, sellerBottom + 3), right, coral);
  y = Math.max(y, sellerBottom + 39);
  text("FACTUUR", left, y, 52, true);
  y += 91;

  const buyerBottom = address(invoice.buyer, left, y, middle - left - 42);
  const fields = [
    ["Factuurnummer", invoice.number],
    ["Factuurdatum", date.format(invoice.issuedAt)],
    ["Bestelnummer", invoice.orderName],
    ...(invoice.orderedAt ? [["Besteldatum", date.format(invoice.orderedAt)]] : []),
    ...(invoice.paymentMethod ? [["Betaalmethode", invoice.paymentMethod]] : []),
  ];
  for (const [label, value] of fields) {
    text(label, middle, y, 21, true);
    for (const row of wrap(value, 21, right - middle - 195)) {
      text(row, middle + 195, y, 21);
      y += 30;
    }
  }
  y = Math.max(y, buyerBottom) + 52;

  tableHeader();
  let subtotal = 0;
  for (const item of invoice.items) {
    const title = item.title.split("/", 1)[0].trim() || "Artikel";
    const rows = wrap(title, 24, quantityColumn - left - 113);
    subtotal += Math.round(Number(item.total) * 100);
    const warrantyRow = item.warrantyMonths === undefined ? -1 : rows.length;
    if (item.warrantyMonths !== undefined) {
      rows.push(`Garantie: ${item.warrantyMonths} ${item.warrantyMonths === 1 ? "maand" : "maanden"}`);
    }
    for (const [index, row] of rows.entries()) {
      if (y + 85 > footer) {
        await addPage();
        startPage();
        text(`Factuur ${invoice.number} · vervolg`, left, y, 28, true);
        y += 56;
        tableHeader();
      }
      text(row, left + 17, y + 14, 24, index === warrantyRow);
      if (index === 0) {
        text(String(item.quantity), quantityColumn, y + 14, 24, false, "center");
        text(amount.format(Number(item.total)), right - 17, y + 14, 24, false, "right");
      }
      y += 34;
    }
    y += 12;
    rule(left, y);
  }

  if (y + 405 > footer) {
    await addPage();
    startPage();
  }
  y += 21;
  const isVatInvoice = invoice.vatAmountCents !== undefined;
  // Item- en verzendprijzen zijn winkelbreed inclusief btw (shop.taxes_included);
  // bij een btw-artikel moet "Subtotaal" het bedrag EXCLUSIEF btw tonen, niet
  // dezelfde (inclusief-btw) som als het totaal — anders lijkt Subtotaal = Totaal.
  const subtotalLabel = isVatInvoice ? "Subtotaal (excl. btw)" : "Subtotaal";
  const subtotalValue = isVatInvoice ? (subtotal - (invoice.vatAmountCents ?? 0)) / 100 : subtotal / 100;
  const totals: [string, string][] = [[subtotalLabel, amount.format(subtotalValue)]];
  if (Number(invoice.discount) > 0) totals.push(["Korting", `−${amount.format(Number(invoice.discount))}`]);
  totals.push(["Verzendkosten", amount.format(Number(invoice.shipping))]);
  if (isVatInvoice) totals.push(["Btw", amount.format((invoice.vatAmountCents ?? 0) / 100)]);
  for (const [label, value] of totals) {
    text(label, middle + 16, y + 10, 23, true);
    text(value, right - 17, y + 10, 23, false, "right");
    y += 43;
    rule(middle, y);
  }
  ctx.fillStyle = soft;
  ctx.fillRect(middle, y, right - middle, 64);
  rule(middle, y, right, coral);
  text("Totaal", middle + 16, y + 15, 30, true);
  text(amount.format(Number(invoice.total)), right - 17, y + 15, 30, true, "right");

  if (!isVatInvoice) {
    y += 103;
    for (const row of wrap(MARGIN_NOTICE, 23, right - left)) {
      text(row, left, y, 23);
      y += 32;
    }
    text("Bijzondere regeling - gebruikte goederen", left, y, 21);
  }

  await addPage();
  // Keep the PDF data identical for mailing, print and subsequent sends.
  pdf.setTitle(`iSelectStore factuur ${invoice.number}`);
  if (!previewPng) throw new Error("Invoice preview image was not captured.");
  return { pdf: await pdf.save(), previewPng };
}
