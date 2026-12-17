"use strict";

// Lokale afdrukpagina die in Google Chrome wordt geopend. De PDF wordt met
// PDF.js naar pagina-afbeeldingen gerenderd en op een paginaformaat gezet dat
// past bij de Printinstellingen van de app. Zo neemt Chrome het gekozen
// papierformaat, de afdrukstand en het aantal exemplaren over in het
// printvenster. Dubbelzijdig kan Chrome niet vooraf ingesteld krijgen.

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function jsonForScript(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildChromePrintHtml(entry) {
  const kind = entry && entry.kind === "label" ? "label" : "invoice";
  const docTitle = kind === "label" ? "PostNL-label" : "Factuur";
  const orderNumber = String((entry && entry.orderNumber) || "");
  const pageTitle = `${docTitle} ${orderNumber} — iSelectStore Printstation`;
  const data = {
    kind,
    docTitle,
    orderNumber,
    settings: (entry && entry.settings) || {},
    preserveGeometry: Boolean(entry && entry.preserveGeometry),
    pdfBase64: Buffer.from((entry && entry.pdfBuffer) || []).toString("base64"),
  };

  return `<!doctype html>
<html lang="nl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <style>
    :root {
      --navy: #1f3049;
      --coral: #f9858b;
      --ivory: #f7f7f7;
      --line: #dbe3ec;
      --sheet-w: 210mm;
      --sheet-h: 297mm;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #e9edf2; color: var(--navy); font-family: Poppins, "Segoe UI", Arial, sans-serif; }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 20px;
      padding: 14px 22px;
      background: var(--navy);
      color: #fff;
      box-shadow: 0 4px 18px rgba(31, 48, 73, 0.2);
    }
    .eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--coral); }
    h1 { margin: 2px 0 0; font-size: 19px; line-height: 1.2; }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .status { font-size: 12px; color: #dbe3ec; }
    .btn, .linkBtn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      padding: 10px 18px;
      font: inherit;
      font-size: 13px;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid transparent;
    }
    .linkBtn { color: #fff; border-color: rgba(255, 255, 255, 0.35); }
    .linkBtn:hover { border-color: #fff; }
    .btn { background: var(--coral); color: var(--navy); }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .summary {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      padding: 16px 16px 0;
    }
    .chip {
      display: inline-block;
      border-radius: 999px;
      padding: 6px 12px;
      background: #fff;
      border: 1px solid var(--line);
      font-size: 12px;
      font-weight: 600;
      color: var(--navy);
    }
    .chip.warn { background: #ffe6ed; border-color: #f5b8bf; }
    .document {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 22px;
      padding: 22px 16px 28px;
    }
    .sheet {
      width: var(--sheet-w);
      height: var(--sheet-h);
      max-width: 100%;
      background: #fff;
      box-shadow: 0 10px 30px rgba(31, 48, 73, 0.18);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sheet img { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; }
    .hint {
      max-width: 760px;
      margin: 0 auto 28px;
      padding: 0 16px;
      text-align: center;
      font-size: 12px;
      line-height: 1.55;
      color: #4b5b70;
    }
    .error {
      padding: 22px;
      border-radius: 14px;
      background: #fff;
      border: 1px solid #f5b8bf;
      color: var(--navy);
    }
    @media print {
      html, body { background: #fff !important; }
      .toolbar, .summary, .hint { display: none !important; }
      .document {
        display: block !important;
        padding: 0 !important;
      }
      .sheet {
        margin: 0 !important;
        width: var(--sheet-w) !important;
        height: var(--sheet-h) !important;
        max-width: none !important;
        box-shadow: none !important;
        break-after: page;
        page-break-after: always;
      }
      .sheet:last-child { break-after: auto; page-break-after: auto; }
    }
  </style>
</head>
<body>
  <header class="toolbar">
    <div>
      <div class="eyebrow">iSelectStore Printstation</div>
      <h1>${escapeHtml(`${docTitle} ${orderNumber}`)}</h1>
    </div>
    <div class="actions">
      <span id="status" class="status">PDF laden...</span>
      <a id="originalPdf" class="linkBtn" href="#" target="_blank" rel="noopener">Originele PDF</a>
      <button id="printBtn" class="btn" type="button" disabled>Printen</button>
    </div>
  </header>
  <div id="summary" class="summary" aria-live="polite"></div>
  <main id="pages" class="document"></main>
  <p id="hint" class="hint"></p>
  <script id="job-data" type="application/json">${jsonForScript(data)}</script>
  <script type="module" src="/print-app.mjs"></script>
</body>
</html>
`;
}

const CHROME_PRINT_APP_JS = `import * as pdfjsLib from "/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";

const job = JSON.parse(document.getElementById("job-data").textContent);
const pagesEl = document.getElementById("pages");
const statusEl = document.getElementById("status");
const printBtn = document.getElementById("printBtn");
const summaryEl = document.getElementById("summary");
const hintEl = document.getElementById("hint");
const originalPdf = document.getElementById("originalPdf");
const MM_PER_PT = 25.4 / 72;
const RENDER_DPI = 250;

function fmtMm(value) {
  return String(Math.round(Number(value) * 10) / 10);
}

function formatSize(width, height) {
  return fmtMm(width) + " × " + fmtMm(height) + " mm";
}

function resolveSheet(kind, settings, naturalMm) {
  const invoiceSizes = {
    A4: [210, 297],
    A5: [148, 210],
    A6: [105, 148],
    Letter: [215.9, 279.4],
    Legal: [215.9, 355.6],
  };
  const labelSizes = {
    "100x150": [100, 150],
    "4x6": [101.6, 152.4],
    A6: [105, 148],
  };
  const naturalLandscape = naturalMm.width > naturalMm.height;
  let base;
  if (settings.paperSize === "custom") {
    base = [Number(settings.customWidthMm), Number(settings.customHeightMm)];
    if (!base.every(function (n) { return Number.isFinite(n) && n > 0; })) {
      base = [210, 297];
    }
  } else if (settings.paperSize === "default") {
    base = [naturalMm.width, naturalMm.height];
  } else {
    const sizes = kind === "label" ? labelSizes : invoiceSizes;
    base = sizes[settings.paperSize] || (kind === "label" ? [naturalMm.width, naturalMm.height] : [210, 297]);
  }

  if (settings.orientation === "auto") {
    if (settings.paperSize === "custom" || settings.paperSize === "default") {
      const landscape = base[0] > base[1];
      return { width: base[0], height: base[1], orientation: landscape ? "landscape" : "portrait" };
    }
    const shortSide = Math.min(base[0], base[1]);
    const longSide = Math.max(base[0], base[1]);
    return naturalLandscape
      ? { width: longSide, height: shortSide, orientation: "landscape" }
      : { width: shortSide, height: longSide, orientation: "portrait" };
  }

  const shortSide = Math.min(base[0], base[1]);
  const longSide = Math.max(base[0], base[1]);
  return settings.orientation === "landscape"
    ? { width: longSide, height: shortSide, orientation: "landscape" }
    : { width: shortSide, height: longSide, orientation: "portrait" };
}

function paperName(kind, settings, sheet, naturalMm) {
  if (kind === "label" && settings.paperSize === "default") {
    return "Printerstandaard (" + formatSize(sheet.width, sheet.height) + ")";
  }
  if (settings.paperSize === "custom") {
    return "Aangepast (" + formatSize(sheet.width, sheet.height) + ")";
  }
  const names = {
    A4: "A4",
    A5: "A5",
    A6: "A6",
    Letter: "Letter",
    Legal: "Legal",
    "100x150": "10 × 15 cm",
    "4x6": "4 × 6 inch",
    default: "Printerstandaard",
  };
  return (names[settings.paperSize] || "Papier") + " (" + formatSize(sheet.width, sheet.height) + ")";
}

function duplexLabel(value) {
  if (value === "simplex") return "eenzijdig";
  if (value === "longEdge") return "lange zijde";
  if (value === "shortEdge") return "korte zijde";
  return "printerstandaard";
}

function addChip(text, warn) {
  const chip = document.createElement("span");
  chip.className = "chip" + (warn ? " warn" : "");
  chip.textContent = text;
  summaryEl.appendChild(chip);
}

function showSummary(sheet, naturalMm) {
  const settings = job.settings || {};
  const copies = Math.min(10, Math.max(1, Math.round(Number(settings.copies) || 1)));
  const orientationText = settings.orientation === "auto"
    ? "Automatisch (" + (sheet.orientation === "landscape" ? "liggend" : "staand") + ")"
    : (sheet.orientation === "landscape" ? "Liggend" : "Staand");
  summaryEl.replaceChildren();
  addChip("Papier: " + paperName(job.kind, settings, sheet, naturalMm));
  addChip("Afdrukstand: " + orientationText);
  if (job.kind === "label" && settings.rotation) addChip("Labelrotatie: " + settings.rotation + "°");
  if (job.kind === "label") {
    const density = [50, 60, 70, 80, 90, 100].includes(Number(settings.printDensity)) ? Number(settings.printDensity) : 100;
    if (density < 100) addChip("Printdichtheid: " + density + "%");
  }
  addChip("Exemplaren: " + copies + (copies > 1 ? " (herhaald in document)" : ""));
  if (job.kind === "invoice") {
    const duplex = duplexLabel(settings.duplex);
    addChip("Dubbelzijdig: " + duplex, settings.duplex !== "default");
  }

  let hint = "Papierformaat, afdrukstand en exemplaren zijn meegenomen vanuit de Printinstellingen. Kies in Chrome alleen nog de printer en druk op Ctrl+P of klik op Printen.";
  if (job.kind === "invoice" && settings.duplex && settings.duplex !== "default") {
    hint += " Dubbelzijdig (" + duplexLabel(settings.duplex) + ") kan Chrome niet vooraf instellen; kies dat in het Chrome-printvenster.";
  }
  if (copies > 1) {
    hint += " Laat het aantal exemplaren in Chrome op 1 staan; de exemplaren staan al in het document.";
  }
  hintEl.textContent = hint;
}

async function boot() {
  originalPdf.href = location.pathname + "/original.pdf";
  try {
    const binary = atob(job.pdfBase64 || "");
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

    const pdf = await pdfjsLib.getDocument({
      data: bytes,
      standardFontDataUrl: "/pdfjs/standard_fonts/",
    }).promise;
    const firstPage = await pdf.getPage(1);
    const naturalViewport = firstPage.getViewport({ scale: 1 });
    const naturalMm = {
      width: naturalViewport.width * MM_PER_PT,
      height: naturalViewport.height * MM_PER_PT,
    };
    const settings = job.settings || {};
    const preserveGeometry = job.preserveGeometry === true;
    const explicitRotation = !preserveGeometry && job.kind === "label" ? Number(settings.rotation) || 0 : 0;
    const rotatedMm = explicitRotation % 180 ? { width: naturalMm.height, height: naturalMm.width } : naturalMm;
    const sheet = preserveGeometry
      ? {
          width: naturalMm.width,
          height: naturalMm.height,
          orientation: naturalMm.width > naturalMm.height ? "landscape" : "portrait",
        }
      : resolveSheet(job.kind, settings, rotatedMm);

    const pageStyle = document.createElement("style");
    pageStyle.textContent = "@page { size: " + fmtMm(sheet.width) + "mm " + fmtMm(sheet.height) + "mm; margin: 0; }";
    document.head.appendChild(pageStyle);
    document.documentElement.style.setProperty("--sheet-w", fmtMm(sheet.width) + "mm");
    document.documentElement.style.setProperty("--sheet-h", fmtMm(sheet.height) + "mm");
    showSummary(sheet, rotatedMm);

    statusEl.textContent = "PDF wordt voorbereid...";
    const scale = RENDER_DPI / 72;
    const targetLandscape = sheet.width > sheet.height;
    const printDensity = job.kind === "label" && [50, 60, 70, 80, 90, 100].includes(Number(settings.printDensity))
      ? Number(settings.printDensity)
      : 100;
    const pageImages = [];
    const pageBoxes = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = number === 1 ? firstPage : await pdf.getPage(number);
      const natural = page.getViewport({ scale: 1 });
      const pageLandscape = natural.width > natural.height;
      let rotation = preserveGeometry ? 0 : (natural.rotation + explicitRotation) % 360;
      if (!preserveGeometry && !explicitRotation && pageLandscape !== targetLandscape) rotation = (rotation + 90) % 360;
      const viewport = page.getViewport({ scale: scale, rotation: rotation });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: viewport }).promise;
      if (printDensity < 100) {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const pixels = imageData.data;
        const factor = printDensity / 100;
        for (let i = 0; i < pixels.length; i += 4) {
          pixels[i] = 255 - Math.round((255 - pixels[i]) * factor);
          pixels[i + 1] = 255 - Math.round((255 - pixels[i + 1]) * factor);
          pixels[i + 2] = 255 - Math.round((255 - pixels[i + 2]) * factor);
        }
        ctx.putImageData(imageData, 0, 0);
      }
      pageImages.push(canvas.toDataURL("image/png"));
      if (preserveGeometry) pageBoxes.push(Array.from(page.view));
    }

    window.__printStationResult = {
      ok: true,
      sheet: { width: sheet.width, height: sheet.height, orientation: sheet.orientation },
      pages: pageImages,
      pageBoxes: pageBoxes,
    };

    const copies = Math.min(10, Math.max(1, Math.round(Number(settings.copies) || 1)));
    pagesEl.replaceChildren();
    for (let copy = 0; copy < copies; copy += 1) {
      for (let index = 0; index < pageImages.length; index += 1) {
        const sheetEl = document.createElement("section");
        sheetEl.className = "sheet";
        const img = document.createElement("img");
        img.src = pageImages[index];
        img.alt = job.docTitle + " " + job.orderNumber + " pagina " + (index + 1);
        sheetEl.appendChild(img);
        pagesEl.appendChild(sheetEl);
      }
    }
    statusEl.textContent = pdf.numPages + " pagina" + (pdf.numPages === 1 ? "" : "'s") + " · " + (copies === 1 ? "1 exemplaar" : copies + " exemplaren");
    printBtn.disabled = false;
    printBtn.addEventListener("click", function () { window.print(); });
  } catch (err) {
    console.error(err);
    window.__printStationResult = { ok: false, error: "De PDF kon niet worden weergegeven." };
    statusEl.textContent = "Weergeven mislukt.";
    pagesEl.replaceChildren();
    const message = document.createElement("p");
    message.className = "error";
    message.textContent = "De PDF kon niet worden weergegeven. Gebruik de knop Originele PDF.";
    pagesEl.appendChild(message);
    hintEl.textContent = "";
  }
}

boot();
`;

module.exports = { CHROME_PRINT_APP_JS, buildChromePrintHtml };
