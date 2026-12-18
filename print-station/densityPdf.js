"use strict";

// Maakt een label-PDF lichter zonder de paginageometrie te veranderen.
// De originele pagina's blijven bestaan met dezelfde MediaBox, CropBox,
// /Rotate en overige page boxes; alleen de inhoud van elke pagina wordt
// vervangen door een lichtere afbeelding die precies het zichtbare
// paginavlak vult.

const { PDFDocument, PDFName } = require("pdf-lib");

const PNG_DATA_URL = /^data:image\/png;base64,(.+)$/s;

async function applyDensityImages(pdfBuffer, pageImages, pageBoxes) {
  if (!Array.isArray(pageImages) || !pageImages.length) {
    throw new Error("De PDF heeft geen pagina's.");
  }
  if (!Array.isArray(pageBoxes) || pageBoxes.length !== pageImages.length) {
    throw new Error("Pagina-informatie ontbreekt.");
  }
  const pdf = await PDFDocument.load(pdfBuffer);
  const pages = pdf.getPages();
  if (pages.length !== pageImages.length) {
    throw new Error("Aantal pagina's komt niet overeen.");
  }
  for (let index = 0; index < pages.length; index += 1) {
    const box = pageBoxes[index];
    if (!Array.isArray(box) || box.length !== 4 || !box.every((value) => Number.isFinite(Number(value)))) {
      throw new Error("Paginaformaat kon niet worden bepaald.");
    }
    const [x0, y0, x1, y1] = box.map(Number);
    if (!(x1 > x0 && y1 > y0)) {
      throw new Error("Paginaformaat kon niet worden bepaald.");
    }
    const match = PNG_DATA_URL.exec(String(pageImages[index] || ""));
    if (!match) {
      throw new Error("PDF-pagina kon niet worden voorbereid.");
    }
    const image = await pdf.embedPng(Buffer.from(match[1], "base64"));
    const page = pages[index];
    // Verwijder de oude (donkere) inhoudsstromen. De paginadictionary en alle
    // page boxes en /Rotate blijven ongewijzigd.
    page.node.set(PDFName.of("Contents"), pdf.context.obj([]));
    page.drawImage(image, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
  }
  return Buffer.from(await pdf.save());
}

module.exports = { applyDensityImages };
