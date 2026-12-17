"use strict";

// iSelectStore Printstation — cross-platform Electron main process.
// Leest de bestaande mobiele printwachtrij (mobile_print_jobs) via de
// hoofdapp-API. De renderer krijgt nooit het adminwachtwoord; alle
// netwerk- en printacties lopen via dit proces.

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  nativeImage,
  Notification,
  safeStorage,
  shell,
} = require("electron");
const fs = require("fs");
const { PDFDocument, degrees } = require("pdf-lib");
const path = require("path");
const crypto = require("crypto");
const http = require("http");
const { execFile, spawn } = require("child_process");
const { pathToFileURL } = require("url");
const { promisify } = require("util");
const { CHROME_PRINT_APP_JS, buildChromePrintHtml } = require("./chromePrintPage");
const { buildWindowsPrintEncodedCommand } = require("./windowsPrint");

const execFileAsync = promisify(execFile);

const APP_NAME = "iSelectStore Printstation";
const APP_ID = "nl.iselectstore.printstation";
const DEFAULT_BACKEND_URL = "https://ucwekluofewm5m92pdptoxbh.85.190.105.138.sslip.io";
const POLL_INTERVAL_MS = 3000;
const REQUEST_TIMEOUT_MS = 15000;
const MAX_EVENTS = 6;
const INVOICE_PAPER_SIZES = new Set(["A4", "A5", "A6", "Letter", "Legal", "custom"]);
const LABEL_PAPER_SIZES = new Set(["default", "100x150", "4x6", "A6", "custom"]);
const PRINT_DENSITIES = new Set([100, 90, 80, 70, 60, 50]);
const PRINT_ORIENTATIONS = new Set(["auto", "portrait", "landscape"]);
const DUPLEX_MODES = new Set(["default", "simplex", "longEdge", "shortEdge"]);
const PAPER_DEFS = {
  invoice: {
    A4: { cups: "A4", electron: "A4" },
    A5: { cups: "A5", electron: "A5" },
    A6: { cups: "A6", electron: "A6" },
    Letter: { cups: "Letter", electron: "Letter" },
    Legal: { cups: "Legal", electron: "Legal" },
  },
  label: {
    "100x150": { cups: "Custom.100x150mm", electron: { width: 100000, height: 150000 } },
    "4x6": { cups: "Custom.4x6in", electron: { width: 101600, height: 152400 } },
    A6: { cups: "A6", electron: "A6" },
  },
};

let mainWindow = null;
let tray = null;
let isQuitting = false;
let pollTimer = null;
let pollInFlight = false;
let productionPollInFlight = false;
let lastProductionError = "";
let stateEpoch = 0;
let baselinePending = true;

let config = defaultConfig();
let runtimePassword = "";
let connection = { state: "connecting", message: "Verbinden...", lastCheckedAt: null };
let jobs = { invoice: null, label: null };
let events = [];

const previewCache = new Map();
const autoAttempted = new Set();
const openAttempted = new Set();
const printingLocks = new Set();
const openingLocks = new Set();
const PDFJS_DIR = path.join(__dirname, "node_modules", "pdfjs-dist");
let chromePrintServer = null;
let chromePrintPort = 0;
const chromePrintPages = new Map();

function defaultConfig() {
  return {
    backendUrl: DEFAULT_BACKEND_URL,
    passwordEnc: "",
    invoicePrinter: "",
    labelPrinter: "",
    autoPrint: true,
    productionOrders: false,
    openInChrome: { invoice: false, label: false },
    autoStart: false,
    printSettings: defaultPrintSettings(),
    seenInvoiceId: null,
    seenLabelId: null,
  };
}

function defaultPrintSettings() {
  return {
    invoice: {
      paperSize: "A4",
      customWidthMm: 210,
      customHeightMm: 297,
      orientation: "auto",
      duplex: "default",
      copies: 1,
    },
    label: {
      paperSize: "default",
      customWidthMm: 100,
      customHeightMm: 150,
      orientation: "auto",
      rotation: 0,
      printDensity: 100,
      copies: 1,
    },
  };
}

function formatMm(value) {
  return String(Math.round(Number(value) * 10) / 10);
}

function clampDecimal(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function labelPrintDensity(kind, settings) {
  if (kind !== "label") return 100;
  const density = Number(settings && settings.printDensity);
  return PRINT_DENSITIES.has(density) ? density : 100;
}

function normalizePrintSettings(raw) {
  const defaults = defaultPrintSettings();
  const src = raw && typeof raw === "object" ? raw : {};
  const inv = src.invoice && typeof src.invoice === "object" ? src.invoice : {};
  const lab = src.label && typeof src.label === "object" ? src.label : {};
  return {
    invoice: {
      paperSize: INVOICE_PAPER_SIZES.has(inv.paperSize) ? inv.paperSize : defaults.invoice.paperSize,
      customWidthMm: clampDecimal(inv.customWidthMm, 50, 500, defaults.invoice.customWidthMm),
      customHeightMm: clampDecimal(inv.customHeightMm, 50, 500, defaults.invoice.customHeightMm),
      orientation: PRINT_ORIENTATIONS.has(inv.orientation) ? inv.orientation : defaults.invoice.orientation,
      duplex: DUPLEX_MODES.has(inv.duplex) ? inv.duplex : defaults.invoice.duplex,
      copies: clampInt(inv.copies, 1, 10, defaults.invoice.copies),
    },
    label: {
      paperSize: LABEL_PAPER_SIZES.has(lab.paperSize) ? lab.paperSize : defaults.label.paperSize,
      customWidthMm: clampDecimal(lab.customWidthMm, 20, 300, defaults.label.customWidthMm),
      customHeightMm: clampDecimal(lab.customHeightMm, 20, 300, defaults.label.customHeightMm),
      orientation: PRINT_ORIENTATIONS.has(lab.orientation) ? lab.orientation : defaults.label.orientation,
      rotation: [90, 180, 270].includes(Number(lab.rotation)) ? Number(lab.rotation) : 0,
      printDensity: PRINT_DENSITIES.has(Number(lab.printDensity)) ? Number(lab.printDensity) : defaults.label.printDensity,
      copies: clampInt(lab.copies, 1, 10, defaults.label.copies),
    },
  };
}

function resolvePaper(kind, settings) {
  if (!settings || settings.paperSize === "default") return null;
  if (settings.paperSize === "custom") {
    const width = Number(settings.customWidthMm);
    const height = Number(settings.customHeightMm);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
    return {
      cups: `Custom.${formatMm(width)}x${formatMm(height)}mm`,
      electron: { width: Math.round(width * 1000), height: Math.round(height * 1000) },
    };
  }
  return (PAPER_DEFS[kind] && PAPER_DEFS[kind][settings.paperSize]) || null;
}

function buildLpArgs(filePath, printerName, kind, settings) {
  const args = ["-d", printerName];
  const paper = resolvePaper(kind, settings);
  if (paper) args.push("-o", `media=${paper.cups}`);
  if (settings) {
    if (settings.orientation === "landscape") args.push("-o", "orientation-requested=4");
    else if (settings.orientation === "portrait") args.push("-o", "orientation-requested=3");
    if (kind === "invoice") {
      if (settings.duplex === "simplex") args.push("-o", "sides=one-sided");
      else if (settings.duplex === "longEdge") args.push("-o", "sides=two-sided-long-edge");
      else if (settings.duplex === "shortEdge") args.push("-o", "sides=two-sided-short-edge");
    }
    const copies = Math.max(1, Math.min(10, Number(settings.copies) || 1));
    if (copies > 1) args.push("-n", String(copies));
  }
  args.push(filePath);
  return args;
}

function buildElectronPrintOptions(printerName, kind, settings) {
  const options = { silent: true, printBackground: true, deviceName: printerName };
  const paper = resolvePaper(kind, settings);
  if (paper) options.pageSize = paper.electron;
  if (settings) {
    if (settings.orientation === "landscape") options.landscape = true;
    else if (settings.orientation === "portrait") options.landscape = false;
    if (kind === "invoice") {
      if (settings.duplex === "simplex") options.duplexMode = "simplex";
      else if (settings.duplex === "longEdge") options.duplexMode = "longEdge";
      else if (settings.duplex === "shortEdge") options.duplexMode = "shortEdge";
    }
    const copies = Math.max(1, Math.min(10, Number(settings.copies) || 1));
    if (copies > 1) options.copies = copies;
  }
  return options;
}

function configPath() {
  return path.join(app.getPath("userData"), "printstation-config.json");
}

function cacheDir() {
  return path.join(app.getPath("userData"), "print-cache");
}

function iconPath(file) {
  return path.join(__dirname, "assets", file);
}

function normalizeId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function isKind(kind) {
  return kind === "invoice" || kind === "label";
}

function jobLabel(kind) {
  return kind === "invoice" ? "Factuur" : "PostNL-label";
}

function normalizeBackendUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return { ok: false, error: "Vul de backend-URL in." };
  if (value.length > 500) return { ok: false, error: "De backend-URL is te lang." };
  let url;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: "De backend-URL is ongeldig." };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, error: "Gebruik een http- of https-adres." };
  }
  if (url.username || url.password) {
    return { ok: false, error: "Zet geen gebruikersnaam of wachtwoord in de URL." };
  }
  const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol === "http:" && !local) {
    return {
      ok: false,
      error: "Gebruik een https-adres. Het adminwachtwoord wordt anders onbeveiligd verstuurd.",
    };
  }
  url.hash = "";
  url.search = "";
  return { ok: true, url: url.toString().replace(/\/+$/, "") };
}

function loadConfig() {
  let stored = {};
  try {
    stored = JSON.parse(fs.readFileSync(configPath(), "utf8"));
  } catch {
    stored = {};
  }
  config = { ...defaultConfig(), ...(stored && typeof stored === "object" ? stored : {}) };

  const normalized = normalizeBackendUrl(config.backendUrl);
  config.backendUrl = normalized.ok ? normalized.url : DEFAULT_BACKEND_URL;
  config.invoicePrinter = typeof config.invoicePrinter === "string" ? config.invoicePrinter : "";
  config.labelPrinter = typeof config.labelPrinter === "string" ? config.labelPrinter : "";
  const storedOpenInChrome = config.openInChrome;
  config.openInChrome = {
    invoice: storedOpenInChrome === true || Boolean(storedOpenInChrome && storedOpenInChrome.invoice),
    label: storedOpenInChrome === true || Boolean(storedOpenInChrome && storedOpenInChrome.label),
  };
  config.autoPrint = config.autoPrint !== false;
  config.productionOrders = config.productionOrders === true;
  config.autoStart = config.autoStart === true;
  config.printSettings = normalizePrintSettings(config.printSettings);
  config.seenInvoiceId = normalizeId(config.seenInvoiceId);
  config.seenLabelId = normalizeId(config.seenLabelId);
  config.passwordEnc = typeof config.passwordEnc === "string" ? config.passwordEnc : "";

  runtimePassword = "";
  if (config.passwordEnc && safeStorage.isEncryptionAvailable()) {
    try {
      runtimePassword = safeStorage.decryptString(Buffer.from(config.passwordEnc, "base64"));
    } catch {
      runtimePassword = "";
      config.passwordEnc = "";
    }
  }
}

function saveConfigFile() {
  try {
    const file = configPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(config, null, 2), { mode: 0o600 });
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // Windows negeert chmod; de map van userData is al per gebruiker.
    }
  } catch (err) {
    console.error("[printstation] config opslaan mislukt:", err instanceof Error ? err.message : err);
  }
}

function pruneCache() {
  try {
    fs.rmSync(cacheDir(), { recursive: true, force: true });
  } catch {
    // Best effort: oude PDF's zijn geen reden om de app niet te starten.
  }
}

function publicConfig() {
  return {
    backendUrl: config.backendUrl,
    invoicePrinter: config.invoicePrinter,
    labelPrinter: config.labelPrinter,
    autoPrint: config.autoPrint,
    productionOrders: config.productionOrders,
    openInChrome: { invoice: config.openInChrome.invoice, label: config.openInChrome.label },
    autoStart: config.autoStart,
    printSettings: normalizePrintSettings(config.printSettings),
    hasPassword: Boolean(runtimePassword),
    passwordStored: Boolean(config.passwordEnc),
  };
}

function publicJob(job) {
  if (!job) return null;
  return {
    id: job.id,
    orderNumber: job.orderNumber,
    createdAt: job.createdAt,
    status: job.status,
    statusMessage: job.statusMessage,
    printedAt: job.printedAt,
    openedAt: job.openedAt || null,
  };
}

function buildState() {
  return {
    config: publicConfig(),
    connection: { ...connection },
    jobs: { invoice: publicJob(jobs.invoice), label: publicJob(jobs.label) },
    events: events.slice(),
    platform: process.platform,
    appVersion: app.getVersion(),
  };
}

function broadcast() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("state-update", buildState());
  }
}

function addEvent(text, tone = "info", kind = "system") {
  events.unshift({
    id: `${Date.now()}-${events.length}`,
    time: new Date().toISOString(),
    text,
    tone,
    kind,
  });
  events = events.slice(0, MAX_EVENTS);
}

function setConnection(state, message) {
  const changed = connection.state !== state || connection.message !== message;
  connection = {
    state,
    message,
    lastCheckedAt: state === "connected" ? new Date().toISOString() : connection.lastCheckedAt,
  };
  return changed;
}

function authHeaders(extra = {}) {
  return { "x-admin-password": runtimePassword || "", ...extra };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeJob(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = normalizeId(raw.id);
  if (!id) return null;
  return {
    id,
    orderNumber: String(raw.orderNumber || `#${id}`),
    createdAt: raw.createdAt ? String(raw.createdAt) : null,
  };
}

function makeJob(incoming, status) {
  return {
    id: incoming.id,
    orderNumber: incoming.orderNumber,
    createdAt: incoming.createdAt,
    status,
    statusMessage: "",
    printedAt: null,
    openedAt: null,
  };
}

function processIncoming(kind, rawJob, isBaseline) {
  const incoming = normalizeJob(rawJob);
  const seenKey = kind === "invoice" ? "seenInvoiceId" : "seenLabelId";
  const previous = jobs[kind];

  if (isBaseline) {
    if (incoming) {
      config[seenKey] = incoming.id;
      jobs[kind] = makeJob(incoming, "idle");
      return { changed: true, isNew: false };
    }
    jobs[kind] = null;
    return { changed: previous !== null, isNew: false };
  }

  if (!incoming) {
    const changed = previous !== null;
    jobs[kind] = null;
    return { changed, isNew: false };
  }

  const seen = normalizeId(config[seenKey]);
  if (seen !== null && incoming.id === seen) {
    if (!previous || previous.id !== incoming.id) {
      jobs[kind] = makeJob(incoming, "idle");
      return { changed: true, isNew: false };
    }
    return { changed: false, isNew: false };
  }

  config[seenKey] = incoming.id;
  jobs[kind] = makeJob(incoming, "new");
  addEvent(`Nieuwe ${jobLabel(kind).toLowerCase()}: ${incoming.orderNumber}`, "info", kind);
  return { changed: true, isNew: true, job: jobs[kind] };
}

async function pollOnce() {
  if (pollInFlight) return;
  pollInFlight = true;
  const epoch = stateEpoch;

  try {
    if (!runtimePassword) {
      const changed = setConnection("unauthorized", "Adminwachtwoord ontbreekt");
      if (changed) broadcast();
      return;
    }

    let res;
    try {
      res = await fetchWithTimeout(`${config.backendUrl}/api/print-mobile/pending`, {
        headers: authHeaders({ Accept: "application/json" }),
      });
    } catch {
      if (epoch !== stateEpoch) return;
      if (setConnection("disconnected", "Geen verbinding met de backend")) broadcast();
      return;
    }
    if (epoch !== stateEpoch) return;

    if (res.status === 401 || res.status === 403) {
      if (setConnection("unauthorized", "Adminwachtwoord onjuist")) broadcast();
      return;
    }
    if (!res.ok) {
      if (setConnection("error", `Backend gaf HTTP ${res.status}`)) broadcast();
      return;
    }

    let data;
    try {
      data = await res.json();
    } catch {
      if (epoch !== stateEpoch) return;
      if (setConnection("error", "Ongeldig antwoord van de backend")) broadcast();
      return;
    }
    if (epoch !== stateEpoch) return;

    connection = {
      state: "connected",
      message: "Verbonden",
      lastCheckedAt: new Date().toISOString(),
    };

    const isBaseline = baselinePending;
    const invoiceResult = processIncoming("invoice", data.invoice, isBaseline);
    const labelResult = processIncoming("label", data.label, isBaseline);
    if (isBaseline) baselinePending = false;

    if (invoiceResult.changed || labelResult.changed || isBaseline) saveConfigFile();
    broadcast();

    if (!isBaseline) {
      if (invoiceResult.isNew) scheduleNewJobAction("invoice", jobs.invoice);
      if (labelResult.isNew) scheduleNewJobAction("label", jobs.label);
    }
    if (config.productionOrders) void pollProductionOrder();
  } finally {
    pollInFlight = false;
  }
}

async function pollProductionOrder() {
  if (productionPollInFlight) return;
  const kinds = ["invoice", "label"].filter(kind =>
    !printingLocks.has(kind) && !openingLocks.has(kind) &&
    (config.openInChrome[kind] || (config.autoPrint && (kind === "invoice" ? config.invoicePrinter : config.labelPrinter)))
  );
  if (!kinds.length) return;

  productionPollInFlight = true;
  const endpoint = `${config.backendUrl}/api/printstation/orders`;
  const headers = authHeaders({ "Content-Type": "application/json" });
  const post = (body) => fetchWithTimeout(endpoint, { method: "POST", headers, body: JSON.stringify(body) });
  const epoch = stateEpoch;
  function reportError(message) {
    if (lastProductionError === message) return;
    lastProductionError = message;
    addEvent(message, "error", "system");
    broadcast();
  }
  try {
    const response = await post({ kinds });
    if (!response.ok) return reportError(`Shopify-printwachtrij geeft HTTP ${response.status}.`);
    const data = await response.json();
    if (!data.enabled) return reportError("Automatisch verwerken van Shopify-bestellingen staat uit op de server.");
    lastProductionError = "";
    const job = data.job;
    if (!job) return;
    let outcome = "review";
    try {
      if (stateEpoch === epoch && config.productionOrders) {
        const chrome = config.openInChrome[job.kind];
        const printer = job.kind === "invoice" ? config.invoicePrinter : config.labelPrinter;
        if (chrome || (config.autoPrint && printer)) {
          const result = chrome
            ? await openJobInChrome(job.kind, job.id, job)
            : await printJobInternal(job.kind, job.id, job);
          if (result.ok) outcome = chrome ? "opened" : "submitted";
          else reportError(`Shopify-order ${job.orderNumber} (${jobLabel(job.kind)}): ${result.error}`);
        }
      }
    } finally {
      const completed = await post({ token: job.token, outcome });
      if (!completed.ok) reportError(`Resultaat van Shopify-order ${job.orderNumber} kon niet worden opgeslagen.`);
    }
  } catch {
    reportError("Shopify-printwachtrij tijdelijk niet bereikbaar.");
  } finally {
    productionPollInFlight = false;
  }
}

function scheduleNewJobAction(kind, job) {
  if (!job) return;
  if (config.openInChrome && config.openInChrome[kind]) {
    const openKey = `${kind}:${job.id}`;
    if (openAttempted.has(openKey)) return;
    openAttempted.add(openKey);
    void openJobInChrome(kind, job.id);
    return;
  }
  const printer = kind === "invoice" ? config.invoicePrinter : config.labelPrinter;
  if (!config.autoPrint) {
    notify(`Nieuwe ${jobLabel(kind).toLowerCase()} klaar`, `${job.orderNumber} — automatisch printen staat uit.`);
    return;
  }
  if (!printer) {
    notify(
      `Nieuwe ${jobLabel(kind).toLowerCase()} klaar`,
      `${job.orderNumber} — kies eerst een printer in de instellingen.`
    );
    return;
  }
  const key = `${kind}:${job.id}`;
  if (autoAttempted.has(key)) return;
  autoAttempted.add(key);
  void printJobInternal(kind, job.id);
}

function chromeCandidates() {
  if (process.platform === "win32") {
    const candidates = [];
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"));
    }
    if (process.env.PROGRAMFILES) {
      candidates.push(path.join(process.env.PROGRAMFILES, "Google", "Chrome", "Application", "chrome.exe"));
    }
    if (process.env["PROGRAMFILES(X86)"]) {
      candidates.push(path.join(process.env["PROGRAMFILES(X86)"], "Google", "Chrome", "Application", "chrome.exe"));
    }
    return candidates;
  }
  if (process.platform === "darwin") {
    return [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      path.join(app.getPath("home"), "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"),
    ];
  }
  return ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/snap/bin/chromium"];
}

function findChromeExecutable() {
  for (const candidate of chromeCandidates()) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Probeer de volgende locatie.
    }
  }
  return null;
}

function sendChromeText(res, status, contentType, body) {
  const buffer = Buffer.from(body, "utf8");
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": buffer.length,
    "Cache-Control": "no-store",
  });
  res.end(buffer);
}

function sendChromeFile(res, filePath, contentType) {
  fs.promises
    .readFile(filePath)
    .then((data) => {
      if (res.writableEnded) return;
      res.writeHead(200, {
        "Content-Type": contentType,
        "Content-Length": data.length,
        "Cache-Control": "no-store",
      });
      res.end(data);
    })
    .catch(() => {
      if (!res.writableEnded) sendChromeText(res, 404, "text/plain; charset=utf-8", "Niet gevonden.");
    });
}

async function handleChromePrintRequest(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendChromeText(res, 405, "text/plain; charset=utf-8", "Methode niet toegestaan.");
    return;
  }
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = url.pathname;

  const originalMatch = pathname.match(/^\/p\/([a-f0-9]{32,64})\/original\.pdf$/);
  if (originalMatch) {
    const entry = chromePrintPages.get(originalMatch[1]);
    if (!entry) {
      sendChromeText(res, 404, "text/plain; charset=utf-8", "Deze afdrukpagina is niet meer beschikbaar.");
      return;
    }
    const safeNumber = String(entry.orderNumber || "document").replace(/[^A-Za-z0-9_-]/g, "_");
    const fileName = `${entry.kind === "label" ? "postnl-label" : "factuur"}-${safeNumber}.pdf`;
    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": entry.pdfBuffer.length,
      "Content-Disposition": `inline; filename="${fileName}"`,
      "Cache-Control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : entry.pdfBuffer);
    return;
  }

  const pageMatch = pathname.match(/^\/p\/([a-f0-9]{32,64})$/);
  if (pageMatch) {
    const entry = chromePrintPages.get(pageMatch[1]);
    if (!entry) {
      sendChromeText(res, 404, "text/plain; charset=utf-8", "Deze afdrukpagina is niet meer beschikbaar.");
      return;
    }
    sendChromeText(res, 200, "text/html; charset=utf-8", buildChromePrintHtml(entry));
    return;
  }

  if (pathname === "/print-app.mjs") {
    sendChromeText(res, 200, "text/javascript; charset=utf-8", CHROME_PRINT_APP_JS);
    return;
  }
  if (pathname === "/pdfjs/pdf.min.mjs") {
    sendChromeFile(res, path.join(PDFJS_DIR, "build", "pdf.min.mjs"), "text/javascript; charset=utf-8");
    return;
  }
  if (pathname === "/pdfjs/pdf.worker.min.mjs") {
    sendChromeFile(res, path.join(PDFJS_DIR, "build", "pdf.worker.min.mjs"), "text/javascript; charset=utf-8");
    return;
  }
  if (pathname.startsWith("/pdfjs/standard_fonts/")) {
    let name = "";
    try {
      name = decodeURIComponent(pathname.slice("/pdfjs/standard_fonts/".length));
    } catch {
      name = "";
    }
    if (!/^[A-Za-z0-9._-]+$/.test(name)) {
      sendChromeText(res, 404, "text/plain; charset=utf-8", "Niet gevonden.");
      return;
    }
    sendChromeFile(res, path.join(PDFJS_DIR, "standard_fonts", name), "application/octet-stream");
    return;
  }
  sendChromeText(res, 404, "text/plain; charset=utf-8", "Niet gevonden.");
}

function ensureChromePrintServer() {
  if (chromePrintServer && chromePrintPort) return Promise.resolve(chromePrintPort);
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      void handleChromePrintRequest(req, res).catch(() => {
        if (!res.writableEnded) {
          try {
            sendChromeText(res, 500, "text/plain; charset=utf-8", "Serverfout.");
          } catch {
            // negeren
          }
        }
      });
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      chromePrintServer = server;
      const address = server.address();
      chromePrintPort = address && typeof address === "object" ? address.port : 0;
      resolve(chromePrintPort);
    });
  });
}

function launchInChrome(target) {
  return new Promise((resolve, reject) => {
    const chromePath = findChromeExecutable();
    if (!chromePath) {
      reject(new Error("Google Chrome is niet gevonden op deze computer."));
      return;
    }

    const targetUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(target) ? target : pathToFileURL(target).href;
    let settled = false;
    let child;
    try {
      child = spawn(chromePath, ["--new-window", targetUrl], {
        detached: true,
        stdio: "ignore",
      });
    } catch (err) {
      reject(new Error(`Google Chrome openen mislukt: ${err.message}`));
      return;
    }

    child.once("error", (err) => {
      if (settled) return;
      settled = true;
      reject(new Error(`Google Chrome openen mislukt: ${err.message}`));
    });
    child.once("spawn", () => {
      if (settled) return;
      settled = true;
      child.unref();
      resolve();
    });
  });
}

async function openJobInChrome(kind, jobId, productionJob) {
  if (!isKind(kind)) return { ok: false, error: "Onbekend documenttype." };
  const job = productionJob || jobs[kind];
  if (!job || job.id !== normalizeId(jobId)) {
    return { ok: false, error: "Deze opdracht is niet meer actueel." };
  }
  if (!runtimePassword) return { ok: false, error: "Stel eerst het adminwachtwoord in." };
  if (openingLocks.has(kind)) return { ok: false, error: "Deze opdracht wordt al geopend." };

  const previousStatus = job.status;
  let printToken = null;
  openingLocks.add(kind);
  job.status = "opening";
  job.statusMessage = "";
  broadcast();

  try {
    if (!fs.existsSync(path.join(PDFJS_DIR, "build", "pdf.min.mjs"))) {
      throw new Error("Chrome-afdrukpagina ontbreekt. Voer 'npm install' uit in de map print-station.");
    }
    const { buffer } = await downloadJobPdf(kind, job.id, productionJob?.token);
    const settings = kind === "invoice" ? config.printSettings.invoice : config.printSettings.label;
    printToken = crypto.randomBytes(24).toString("hex");
    chromePrintPages.set(printToken, {
      kind,
      orderNumber: job.orderNumber,
      pdfBuffer: buffer,
      settings: JSON.parse(JSON.stringify(settings)),
    });
    const port = await ensureChromePrintServer();
    await launchInChrome(`http://127.0.0.1:${port}/p/${printToken}`);
    while (chromePrintPages.size > 8) {
      const oldestToken = chromePrintPages.keys().next().value;
      chromePrintPages.delete(oldestToken);
    }
    printToken = null;
    if (jobs[kind] && jobs[kind].id === job.id && previousStatus !== "printed") {
      job.status = "opened";
      job.openedAt = new Date().toISOString();
      job.statusMessage = "Geopend in Google Chrome.";
    }
    addEvent(`${jobLabel(kind)} ${job.orderNumber} geopend in Google Chrome.`, "success", kind);
    broadcast();
    return { ok: true };
  } catch (err) {
    if (printToken) chromePrintPages.delete(printToken);
    const message = err instanceof Error ? err.message : String(err);
    if (jobs[kind] && jobs[kind].id === job.id && previousStatus !== "printed") {
      job.status = "error";
      job.statusMessage = message;
      addEvent(`Openen van ${jobLabel(kind).toLowerCase()} ${job.orderNumber} mislukt.`, "error", kind);
    }
    broadcast();
    notify("Openen in Chrome mislukt", `${jobLabel(kind)} ${job.orderNumber}: ${message}`);
    return { ok: false, error: message };
  } finally {
    openingLocks.delete(kind);
  }
}

function notify(title, body) {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body, icon: iconPath("icon.png") }).show();
    }
  } catch {
    // Een melding mag het printen nooit blokkeren.
  }
}

async function downloadJobPdf(kind, id, productionToken) {
  const safeId = normalizeId(id);
  if (!safeId) throw new Error("Ongeldige printopdracht.");
  const endpoint = productionToken
    ? `/api/printstation/orders?token=${encodeURIComponent(productionToken)}`
    : `/api/print-mobile/${safeId}/pdf`;
  const res = await fetchWithTimeout(config.backendUrl + endpoint, {
    headers: authHeaders({ Accept: "application/pdf" }),
  });
  if (res.status === 401 || res.status === 403) throw new Error("Adminwachtwoord onjuist.");
  if (!res.ok) throw new Error(`PDF ophalen mislukt (HTTP ${res.status}).`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error("De PDF is leeg.");
  await fs.promises.mkdir(cacheDir(), { recursive: true });
  const filePath = path.join(cacheDir(), `${productionToken ? "shopify-" : ""}${kind}-${safeId}.pdf`);
  await fs.promises.writeFile(filePath, buffer);
  return { filePath, buffer };
}

function printFailureMessage(reason) {
  switch (String(reason || "").toLowerCase()) {
    case "cancelled":
    case "canceled":
      return "Afdrukken is geannuleerd.";
    case "invalid_printer":
    case "printer_unavailable":
      return "Printer niet gevonden. Controleer de printerkeuze in de instellingen.";
    case "no_printers":
      return "Geen printer gevonden op dit systeem.";
    default:
      return `Afdrukken mislukt${reason ? ` (${reason})` : ""}.`;
  }
}

function renderPdfForWindowsPrint(port, token) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let win = null;
    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (win && !win.isDestroyed()) win.destroy();
      } catch {
        // ignore
      }
      fn(arg);
    };

    timer = setTimeout(() => finish(reject, new Error("PDF voorbereiden duurde te lang.")), 45000);
    win = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    win.webContents.once("did-fail-load", (_event, _code, desc) => {
      finish(reject, new Error(`PDF laden mislukt: ${desc}`));
    });
    win.webContents.once("did-finish-load", async () => {
      while (!settled) {
        if (win.isDestroyed()) return;
        try {
          const result = await win.webContents.executeJavaScript("window.__printStationResult || null", true);
          if (result) {
            if (result.ok) return finish(resolve, result);
            return finish(reject, new Error(result.error || "PDF kon niet worden weergegeven."));
          }
        } catch {
          // De pagina is nog bezig met laden; probeer het opnieuw.
        }
        await new Promise((resolveDelay) => setTimeout(resolveDelay, 200));
      }
    });
    win.loadURL(`http://127.0.0.1:${port}/p/${token}`).catch((err) => {
      finish(reject, new Error(`PDF laden mislukt: ${err.message}`));
    });
  });
}

async function printPdfOnWindows(pdfBuffer, printerName, kind, settings) {
  if (!fs.existsSync(path.join(PDFJS_DIR, "build", "pdf.min.mjs"))) {
    throw new Error("Chrome-afdrukpagina ontbreekt. Voer 'npm install' uit in de map print-station.");
  }

  const renderToken = crypto.randomBytes(24).toString("hex");
  chromePrintPages.set(renderToken, {
    kind,
    orderNumber: "",
    pdfBuffer,
    settings: JSON.parse(JSON.stringify(settings)),
  });

  let printDir = null;
  try {
    const port = await ensureChromePrintServer();
    const rendered = await renderPdfForWindowsPrint(port, renderToken);
    const pages = Array.isArray(rendered.pages) ? rendered.pages : [];
    if (!pages.length) throw new Error("De PDF heeft geen pagina's.");
    const sheet = rendered.sheet || {};
    const width = Number(sheet.width);
    const height = Number(sheet.height);
    if (!(width > 0 && height > 0)) throw new Error("Papierformaat kon niet worden bepaald.");

    printDir = path.join(cacheDir(), `windows-print-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`);
    await fs.promises.mkdir(printDir, { recursive: true });
    const imagePaths = [];
    for (let index = 0; index < pages.length; index += 1) {
      const match = /^data:image\/png;base64,(.+)$/s.exec(String(pages[index] || ""));
      if (!match) throw new Error("PDF-pagina kon niet worden voorbereid.");
      const imagePath = path.join(printDir, `page-${index + 1}.png`);
      await fs.promises.writeFile(imagePath, Buffer.from(match[1], "base64"));
      imagePaths.push(imagePath);
    }

    const configPath = path.join(printDir, "job.json");
    const copies = Math.max(1, Math.min(10, Math.round(Number(settings && settings.copies) || 1)));
    const duplex = kind === "invoice" && ["simplex", "longEdge", "shortEdge"].includes(settings && settings.duplex)
      ? settings.duplex
      : "default";
    await fs.promises.writeFile(
      configPath,
      JSON.stringify({
        printerName,
        images: imagePaths,
        paperWidthMm: Math.min(width, height),
        paperHeightMm: Math.max(width, height),
        landscape: width > height,
        usePrinterDefaultPaper: kind === "label" && settings && settings.paperSize === "default",
        copies,
        duplex,
      }),
      "utf8"
    );

    const systemRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
    const powershell = path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    try {
      await execFileAsync(
        powershell,
        [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-EncodedCommand",
          buildWindowsPrintEncodedCommand(configPath),
        ],
        { timeout: 90000, windowsHide: true, maxBuffer: 1024 * 1024 }
      );
    } catch (err) {
      const detail = String((err && err.stderr) || (err && err.message) || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 300);
      throw new Error(detail || "Windows-printen mislukt.");
    }
    return { method: "windows" };
  } finally {
    chromePrintPages.delete(renderToken);
    if (printDir) {
      try {
        await fs.promises.rm(printDir, { recursive: true, force: true });
      } catch {
        // Opruimen mag het printen niet blokkeren.
      }
    }
  }
}

async function buildDensityPdf(pdfBuffer, kind, settings) {
  if (!fs.existsSync(path.join(PDFJS_DIR, "build", "pdf.min.mjs"))) {
    throw new Error("Chrome-afdrukpagina ontbreekt. Voer 'npm install' uit in de map print-station.");
  }
  const renderToken = crypto.randomBytes(24).toString("hex");
  chromePrintPages.set(renderToken, {
    kind,
    orderNumber: "",
    pdfBuffer,
    settings: JSON.parse(JSON.stringify(settings)),
    rawPages: true,
  });
  try {
    const port = await ensureChromePrintServer();
    const rendered = await renderPdfForWindowsPrint(port, renderToken);
    const pages = Array.isArray(rendered.pages) ? rendered.pages : [];
    if (!pages.length) throw new Error("De PDF heeft geen pagina's.");
    const sheet = rendered.sheet || {};
    const widthMm = Number(sheet.width);
    const heightMm = Number(sheet.height);
    if (!(widthMm > 0 && heightMm > 0)) throw new Error("Papierformaat kon niet worden bepaald.");
    const pageWidth = (widthMm / 25.4) * 72;
    const pageHeight = (heightMm / 25.4) * 72;
    const settingsRotation = Number(settings && settings.rotation) || 0;
    const pageRotation = [90, 180, 270].includes(settingsRotation) ? settingsRotation : 0;
    const pdf = await PDFDocument.create();
    for (const dataUrl of pages) {
      const match = /^data:image\/png;base64,(.+)$/s.exec(String(dataUrl || ""));
      if (!match) throw new Error("PDF-pagina kon niet worden voorbereid.");
      const png = await pdf.embedPng(Buffer.from(match[1], "base64"));
      const page = pdf.addPage([pageWidth, pageHeight]);
      page.drawImage(png, { x: 0, y: 0, width: pageWidth, height: pageHeight });
      if (pageRotation) page.setRotation(degrees(pageRotation));
    }
    return Buffer.from(await pdf.save());
  } finally {
    chromePrintPages.delete(renderToken);
  }
}

async function printPdfFile(filePath, printerName, kind, settings, sourceBuffer) {
  if (process.platform === "darwin") {
    // Zelfde route als het bewezen Mac-script: CUPS lp. De labelrotatie zit
    // al in de PDF (/Rotate); de gekozen printinstellingen gaan als lp-opties mee.
    // lp print de PDF ongewijzigd, dus Printdichtheid wordt hier niet toegepast.
    // Daarom eerst de pagina's met de afdrukpagina lichter maken en als PDF
    // met dezelfde /Rotate naar lp sturen.
    let lpFilePath = filePath;
    const tempPaths = [];
    try {
      if (kind === "label" && labelPrintDensity(kind, settings) < 100) {
        const original = sourceBuffer || (await fs.promises.readFile(filePath));
        const densityPdf = await buildDensityPdf(original, kind, settings);
        await fs.promises.mkdir(cacheDir(), { recursive: true });
        lpFilePath = path.join(
          cacheDir(),
          `label-${Date.now()}-${crypto.randomBytes(4).toString("hex")}-density-${labelPrintDensity(kind, settings)}.pdf`
        );
        await fs.promises.writeFile(lpFilePath, densityPdf);
        tempPaths.push(lpFilePath);
      }
      const args = buildLpArgs(lpFilePath, printerName, kind, settings);
      const { stdout } = await execFileAsync("lp", args, { timeout: 30000 });
      return { method: "lp", detail: String(stdout || "").trim() };
    } catch (err) {
      const detail = String(err.stderr || err.message || "").trim();
      throw new Error(`lp-fout: ${detail.slice(0, 300) || "onbekende fout"}`);
    } finally {
      for (const tempPath of tempPaths) {
        try {
          await fs.promises.rm(tempPath, { force: true });
        } catch {
          // Opruimen mag het printen niet blokkeren.
        }
      }
    }
  }
  if (process.platform === "win32") {
    const buffer = sourceBuffer || (await fs.promises.readFile(filePath));
    return printPdfOnWindows(buffer, printerName, kind, settings);
  }
  return printWithElectron(filePath, printerName, kind, settings);
}

function printWithElectron(filePath, printerName, kind, settings) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        plugins: true,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    const finish = (fn, arg) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (!win.isDestroyed()) win.destroy();
      } catch {
        // ignore
      }
      fn(arg);
    };

    const timer = setTimeout(() => finish(reject, new Error("Printen duurde te lang.")), 45000);

    win.webContents.once("did-fail-load", (_event, _code, desc) => {
      finish(reject, new Error(`PDF laden mislukt: ${desc}`));
    });
    win.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        if (settled || win.isDestroyed()) return;
        win.webContents.print(
          buildElectronPrintOptions(printerName, kind, settings),
          (success, failureReason) => {
            if (success) return finish(resolve, { method: "electron" });
            finish(reject, new Error(printFailureMessage(failureReason)));
          }
        );
      }, 900);
    });
    win.loadFile(filePath).catch((err) => finish(reject, new Error(`PDF laden mislukt: ${err.message}`)));
  });
}

async function printJobInternal(kind, jobId, productionJob) {
  if (!isKind(kind)) return { ok: false, error: "Onbekend documenttype." };
  if (!runtimePassword) return { ok: false, error: "Stel eerst het adminwachtwoord in." };
  const job = productionJob || jobs[kind];
  if (!job || job.id !== normalizeId(jobId)) {
    return { ok: false, error: "Deze opdracht is niet meer actueel." };
  }
  const printer = kind === "invoice" ? config.invoicePrinter : config.labelPrinter;
  if (!printer) return { ok: false, error: "Kies eerst een printer in de instellingen." };
  const settings = kind === "invoice" ? config.printSettings.invoice : config.printSettings.label;
  if (printingLocks.has(kind)) return { ok: false, error: "Er loopt al een printopdracht voor dit document." };

  printingLocks.add(kind);
  job.status = "printing";
  job.statusMessage = "";
  broadcast();

  try {
    const downloaded = await downloadJobPdf(kind, job.id, productionJob?.token);
    let filePath = downloaded.filePath;
    const densityRenderHandlesRotation = process.platform === "darwin" && kind === "label" && labelPrintDensity(kind, settings) < 100;
    if (process.platform !== "win32" && kind === "label" && settings.rotation && !densityRenderHandlesRotation) {
      const pdf = await PDFDocument.load(downloaded.buffer);
      for (const page of pdf.getPages()) {
        page.setRotation(degrees((page.getRotation().angle + settings.rotation) % 360));
      }
      filePath = path.join(cacheDir(), `${productionJob ? "shopify-" : ""}label-${job.id}-rotate-${settings.rotation}.pdf`);
      await fs.promises.writeFile(filePath, await pdf.save());
    }
    await printPdfFile(filePath, printer, kind, settings, downloaded.buffer);
    job.status = "printed";
    job.statusMessage = `Afdruktaak aangeboden aan ${printer}.`;
    job.printedAt = new Date().toISOString();
    addEvent(`${jobLabel(kind)} ${job.orderNumber} aangeboden aan ${printer}.`, "success", kind);
    broadcast();
    return { ok: true, printer };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    job.status = "error";
    job.statusMessage = message;
    addEvent(`Printen van ${jobLabel(kind).toLowerCase()} ${job.orderNumber} mislukt.`, "error", kind);
    broadcast();
    notify("Printen mislukt", `${jobLabel(kind)} ${job.orderNumber}: ${message}`);
    return { ok: false, error: message };
  } finally {
    printingLocks.delete(kind);
  }
}

function normalizePrinterList(list) {
  const items = Array.isArray(list) ? list : list ? [list] : [];
  return items
    .map((p) => {
      const rawName = p && (p.name ?? p.Name);
      const name = rawName == null ? "" : String(rawName).trim();
      const rawDisplay = p && (p.displayName ?? p.Name ?? p.name);
      return {
        name,
        displayName: rawDisplay == null || rawDisplay === "" ? name : String(rawDisplay),
        isDefault: Boolean(p && (p.isDefault ?? p.Default)),
      };
    })
    .filter((p) => p.name);
}

async function listElectronPrinters() {
  if (!mainWindow || mainWindow.isDestroyed()) return [];
  const list = await mainWindow.webContents.getPrintersAsync();
  return normalizePrinterList(list);
}

async function listWindowsPrinters() {
  const systemRoot = process.env.SystemRoot || process.env.WINDIR || "C:\\Windows";
  const powershell = path.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$found = @{}",
    "$defaultName = ''",
    "foreach ($p in @(Get-CimInstance Win32_Printer)) { if ($p.Name) { $name = [string]$p.Name; $found[$name] = [bool]$p.Default; if ($p.Default) { $defaultName = $name } } }",
    "foreach ($p in @(Get-Printer)) { if ($p.Name -and -not $found.ContainsKey([string]$p.Name)) { $found[[string]$p.Name] = $false } }",
    "if (-not $defaultName) { $device = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows').Device; if ($device) { $defaultName = ([string]$device).Split(',')[0] } }",
    "$items = @($found.Keys | Sort-Object | ForEach-Object { $n = [string]$_; [pscustomobject]@{ name = $n; isDefault = ($n -eq $defaultName) } })",
    "$items | ConvertTo-Json -Compress",
  ].join("; ");
  const { stdout } = await execFileAsync(
    powershell,
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { timeout: 12000, windowsHide: true, maxBuffer: 1024 * 1024 }
  );
  const text = String(stdout || "").replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  try {
    return normalizePrinterList(JSON.parse(text));
  } catch {
    return [];
  }
}

function mergePrinterLists(primary, secondary) {
  const merged = [];
  const seen = new Set();
  for (const source of [primary, secondary]) {
    for (const printer of source) {
      const key = printer.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...printer });
    }
  }
  const defaultPrinter = primary.find((p) => p.isDefault);
  if (defaultPrinter) {
    const defaultKey = defaultPrinter.name.toLowerCase();
    for (const printer of merged) printer.isDefault = printer.name.toLowerCase() === defaultKey;
  }
  return merged;
}

async function listPrinters() {
  if (process.platform === "darwin") {
    try {
      const [all, defaultResult] = await Promise.all([
        execFileAsync("lpstat", ["-a"], { timeout: 8000 }),
        execFileAsync("lpstat", ["-d"], { timeout: 8000 }).catch(() => ({ stdout: "" })),
      ]);
      const defaultMatch = String(defaultResult.stdout || "").match(/:\s*(\S+)\s*$/m);
      const defaultName = defaultMatch ? defaultMatch[1] : "";
      const names = String(all.stdout || "")
        .split(/\r?\n/)
        .map((line) => line.trim().split(/\s+/)[0])
        .filter(Boolean);
      if (names.length) {
        return {
          ok: true,
          printers: names.map((name) => ({
            name,
            displayName: name,
            isDefault: name === defaultName,
          })),
        };
      }
    } catch {
      // Val terug op de Electron-printerlijst.
    }
  }

  if (process.platform === "win32") {
    const [windowsResult, electronResult] = await Promise.allSettled([
      listWindowsPrinters(),
      listElectronPrinters(),
    ]);
    const windowsPrinters = windowsResult.status === "fulfilled" ? windowsResult.value : [];
    const electronPrinters = electronResult.status === "fulfilled" ? electronResult.value : [];
    if (windowsResult.status === "rejected" && electronResult.status === "rejected") {
      return { ok: false, error: "Printers ophalen mislukt.", printers: [] };
    }
    return { ok: true, printers: mergePrinterLists(windowsPrinters, electronPrinters) };
  }

  try {
    return { ok: true, printers: await listElectronPrinters() };
  } catch {
    return { ok: false, error: "Printers ophalen mislukt.", printers: [] };
  }
}

async function getPreview(kind, jobId) {
  if (!isKind(kind)) return { ok: false, error: "Onbekend documenttype." };
  const id = normalizeId(jobId);
  if (!id) return { ok: false, error: "Ongeldige printopdracht." };
  if (!runtimePassword) return { ok: false, error: "Stel eerst het adminwachtwoord in." };

  const key = `${kind}:${id}`;
  if (previewCache.has(key)) return { ok: true, dataUrl: previewCache.get(key) };

  try {
    const res = await fetchWithTimeout(
      `${config.backendUrl}/api/print-mobile/${id}/pdf?format=label-image`,
      { headers: authHeaders({ Accept: "image/png" }) }
    );
    if (res.status === 401 || res.status === 403) return { ok: false, error: "Adminwachtwoord onjuist." };
    if (!res.ok) return { ok: false, error: `Voorbeeld laden mislukt (HTTP ${res.status}).` };
    const contentType = (res.headers.get("content-type") || "image/png").split(";")[0].trim();
    if (!contentType.startsWith("image/")) return { ok: false, error: "De backend gaf geen afbeelding terug." };
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) return { ok: false, error: "Het voorbeeld is leeg." };

    for (const oldKey of previewCache.keys()) {
      if (oldKey.startsWith(`${kind}:`)) previewCache.delete(oldKey);
    }
    const dataUrl = `data:${contentType};base64,${buffer.toString("base64")}`;
    previewCache.set(key, dataUrl);
    return { ok: true, dataUrl };
  } catch {
    return { ok: false, error: "Geen verbinding met de backend." };
  }
}

async function openJobPdf(kind, jobId) {
  if (!isKind(kind)) return { ok: false, error: "Onbekend documenttype." };
  const job = jobs[kind];
  if (!job || job.id !== normalizeId(jobId)) return { ok: false, error: "Deze opdracht is niet meer actueel." };
  if (!runtimePassword) return { ok: false, error: "Stel eerst het adminwachtwoord in." };
  try {
    if (config.openInChrome && config.openInChrome[kind]) return openJobInChrome(kind, job.id);
    const { filePath } = await downloadJobPdf(kind, job.id);
    const openError = await shell.openPath(filePath);
    if (openError) return { ok: false, error: `PDF kon niet worden geopend: ${openError}` };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function sendTestOrder() {
  if (!runtimePassword) return { ok: false, error: "Sla eerst het adminwachtwoord op." };
  if (baselinePending || connection.state !== "connected") {
    return { ok: false, error: "Wacht tot de wachtrij verbonden is voordat je een test stuurt." };
  }
  try {
    const options = { method: "POST", headers: authHeaders() };
    let res = await fetchWithTimeout(`${config.backendUrl}/api/webhooks/print-test`, options, 60000);
    if (res.status === 404) {
      // Older backends expose the same sandbox trigger under the mobile route.
      res = await fetchWithTimeout(`${config.backendUrl}/api/print-mobile/trigger-sandbox-test`, options, 60000);
    }
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok) {
      return { ok: false, error: data.error || `Backend gaf HTTP ${res.status}.` };
    }
    addEvent(`Testbestelling ${data.orderNumber || ""} aangemaakt.`, "info", "system");
    broadcast();
    setTimeout(() => void pollOnce(), 300);
    return {
      ok: true,
      orderNumber: data.orderNumber || "",
      invoiceJobId: data.invoiceJobId ?? null,
      labelJobId: data.labelJobId ?? null,
    };
  } catch (err) {
    if (err && err.name === "AbortError") return { ok: false, error: "De backend reageerde niet op tijd." };
    return { ok: false, error: "Geen verbinding met de backend." };
  }
}

async function saveSettings(input) {
  const data = input && typeof input === "object" ? input : {};
  const urlResult = normalizeBackendUrl(data.backendUrl);
  if (!urlResult.ok) return { ok: false, error: urlResult.error };

  const newPassword = typeof data.password === "string" ? data.password : "";
  if (!newPassword && !runtimePassword) return { ok: false, error: "Vul het adminwachtwoord in." };
  if (newPassword.length > 1000) return { ok: false, error: "Het wachtwoord is te lang." };

  const nextInvoicePrinter = String(data.invoicePrinter ?? "").trim().slice(0, 200);
  const nextLabelPrinter = String(data.labelPrinter ?? "").trim().slice(0, 200);
  const urlChanged = urlResult.url !== config.backendUrl;
  const credentialsChanged = Boolean(newPassword);

  if (urlChanged) {
    config.seenInvoiceId = null;
    config.seenLabelId = null;
    baselinePending = true;
    jobs = { invoice: null, label: null };
    previewCache.clear();
    autoAttempted.clear();
    openAttempted.clear();
    addEvent("Backend-URL gewijzigd. Wachten op de eerstvolgende opdracht.", "info", "system");
  }

  config.backendUrl = urlResult.url;
  config.invoicePrinter = nextInvoicePrinter;
  config.labelPrinter = nextLabelPrinter;
  const openInput = data.openInChrome && typeof data.openInChrome === "object" ? data.openInChrome : {};
  config.openInChrome = {
    invoice: Boolean(openInput.invoice),
    label: Boolean(openInput.label),
  };
  config.autoPrint = Boolean(data.autoPrint);
  config.productionOrders = data.productionOrders === true;
  config.autoStart = Boolean(data.autoStart);

  let passwordPersisted = Boolean(config.passwordEnc);
  if (newPassword) {
    runtimePassword = newPassword;
    if (safeStorage.isEncryptionAvailable()) {
      config.passwordEnc = safeStorage.encryptString(newPassword).toString("base64");
      passwordPersisted = true;
    } else {
      config.passwordEnc = "";
      passwordPersisted = false;
    }
  }

  if (urlChanged || credentialsChanged) {
    stateEpoch += 1;
    connection = { state: "connecting", message: "Verbinden...", lastCheckedAt: null };
  }

  try {
    app.setLoginItemSettings({ openAtLogin: config.autoStart });
  } catch {
    // Auto-start is een gemak; opslaan mag daar niet op stuklopen.
  }

  saveConfigFile();
  broadcast();
  setTimeout(() => void pollOnce(), 50);

  return { ok: true, passwordStored: passwordPersisted, state: buildState() };
}

function savePrintSettings(input) {
  config.printSettings = normalizePrintSettings(input);
  saveConfigFile();
  broadcast();
  return { ok: true, state: buildState() };
}

function registerIpc() {
  ipcMain.handle("state:get", () => buildState());

  ipcMain.handle("config:save", async (_event, data) => saveSettings(data));

  ipcMain.handle("print-settings:save", async (_event, data) => savePrintSettings(data));

  ipcMain.handle("printers:list", async () => listPrinters());

  ipcMain.handle("jobs:preview", async (_event, payload) => {
    const data = payload && typeof payload === "object" ? payload : {};
    return getPreview(data.kind, data.id);
  });

  ipcMain.handle("jobs:print", async (_event, payload) => {
    const data = payload && typeof payload === "object" ? payload : {};
    return printJobInternal(data.kind, data.id);
  });

  ipcMain.handle("jobs:open", async (_event, payload) => {
    const data = payload && typeof payload === "object" ? payload : {};
    return openJobPdf(data.kind, data.id);
  });

  ipcMain.handle("print:test-order", async () => sendTestOrder());

  ipcMain.handle("app:refresh", async () => {
    await pollOnce();
    return buildState();
  });
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 820,
    minWidth: 860,
    minHeight: 640,
    backgroundColor: "#f7f7f7",
    title: APP_NAME,
    icon: iconPath("icon.png"),
    show: false,
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!String(url).startsWith("file://")) event.preventDefault();
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

function createTray() {
  try {
    let image = nativeImage.createFromPath(iconPath("icon.png"));
    if (image.isEmpty()) image = nativeImage.createFromPath(iconPath("icon.ico"));
    if (image.isEmpty()) return;
    image = image.resize({ width: process.platform === "darwin" ? 18 : 16, height: process.platform === "darwin" ? 18 : 16 });

    tray = new Tray(image);
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: "Openen", click: showWindow },
        { type: "separator" },
        {
          label: "Afsluiten",
          click: () => {
            isQuitting = true;
            app.quit();
          },
        },
      ])
    );
    tray.on("click", showWindow);
  } catch {
    // Op een systeem zonder systeemvak blijft de app gewoon werken.
  }
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollOnce();
  pollTimer = setInterval(() => void pollOnce(), POLL_INTERVAL_MS);
}

async function startApp() {
  if (process.platform === "win32") app.setAppUserModelId(APP_ID);

  loadConfig();
  baselinePending =
    normalizeId(config.seenInvoiceId) === null && normalizeId(config.seenLabelId) === null;
  pruneCache();

  try {
    app.setLoginItemSettings({ openAtLogin: config.autoStart });
  } catch {
    // negeren
  }

  registerIpc();
  createWindow();
  createTray();
  startPolling();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());
  app.whenReady().then(startApp).catch((err) => {
    console.error("[printstation] starten mislukt:", err instanceof Error ? err.message : err);
    app.quit();
  });
}

app.on("before-quit", () => {
  isQuitting = true;
  if (pollTimer) clearInterval(pollTimer);
  if (chromePrintServer) {
    try {
      chromePrintServer.close();
    } catch {
      // negeren
    }
    chromePrintServer = null;
    chromePrintPort = 0;
  }
  chromePrintPages.clear();
});

app.on("window-all-closed", () => {
  // De app blijft op de achtergrond draaien voor automatisch printen.
});

app.on("activate", () => {
  showWindow();
});
