"use strict";

const api = window.printDesk;
const $ = (id) => document.getElementById(id);

function jobUi(kind) {
  const prefix = kind === "invoice" ? "invoice" : "label";
  return {
    card: $(`${prefix}Card`),
    badge: $(`${prefix}Badge`),
    empty: $(`${prefix}Empty`),
    body: $(`${prefix}Body`),
    frame: $(`${prefix}PreviewFrame`),
    sheet: $(`${prefix}Sheet`),
    sheetPage: $(`${prefix}SheetPage`),
    sheetBadge: $(`${prefix}SheetBadge`),
    preview: $(`${prefix}Preview`),
    skeleton: $(`${prefix}PreviewSkeleton`),
    previewError: $(`${prefix}PreviewError`),
    previewErrorText: $(`${prefix}PreviewErrorText`),
    previewRetry: $(`${prefix}PreviewRetry`),
    previewEmpty: $(`${prefix}PreviewEmpty`),
    order: $(`${prefix}Order`),
    meta: $(`${prefix}Meta`),
    printerInfo: $(`${prefix}PrinterInfo`),
    statusError: $(`${prefix}StatusError`),
    printBtn: $(`${prefix}PrintBtn`),
    openBtn: $(`${prefix}OpenBtn`),
  };
}

const ui = {
  invoice: jobUi("invoice"),
  label: jobUi("label"),
};

let state = null;
let lastBackendUrl = null;
let settingsOpen = false;
let printSettingsOpen = false;
let printers = [];
let printersError = "";
let printersLoading = false;
let previews = { invoice: null, label: null };
let previewErrors = { invoice: null, label: null };
let previewLoading = { invoice: null, label: null };
let saving = false;
let savingPrint = false;
let testing = false;
let toastTimer = null;

function jobLabel(kind) {
  return kind === "invoice" ? "Factuur" : "PostNL-label";
}

function fmtTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleString("nl-NL", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function badgeFor(job) {
  switch (job.status) {
    case "new":
      return { text: "Nieuw", className: "badgeNew" };
    case "printing":
      return { text: "Bezig met printen", className: "badgePrinting" };
    case "printed":
      return { text: `Geprint ${fmtTime(job.printedAt)}`, className: "badgePrinted" };
    case "opening":
      return { text: "Openen in Chrome...", className: "badgePrinting" };
    case "opened":
      return {
        text: job.openedAt ? `Geopend in Chrome ${fmtTime(job.openedAt)}` : "Geopend in Chrome",
        className: "badgePrinted",
      };
    case "error":
      return { text: "Printen mislukt", className: "badgeError" };
    default:
      return { text: "Laatste opdracht", className: "badgeIdle" };
  }
}

function setConnectionUI(connection) {
  const pill = $("connectionPill");
  const stateName = connection && connection.state ? connection.state : "connecting";
  pill.dataset.state = stateName;
  $("connectionLabel").textContent =
    stateName === "connected" ? "Verbonden" : (connection && connection.message) || "Verbinden...";
  pill.title = (connection && connection.message) || "";
}

function updateNotice() {
  const banner = $("noticeBanner");
  const conn = state.connection || {};
  const cfg = state.config;
  let show = false;
  let neutral = false;
  let title = "";
  let body = "";

  if (!cfg.hasPassword) {
    show = true;
    neutral = true;
    title = "Printstation instellen";
    body = "Vul de backend-URL en het adminwachtwoord in om printopdrachten te ontvangen.";
  } else if (conn.state === "unauthorized") {
    show = true;
    title = "Wachtwoord controleren";
    body = "Het adminwachtwoord is onjuist of ontbreekt. Pas het aan in de instellingen.";
  } else if (conn.state === "disconnected") {
    show = true;
    title = "Geen verbinding";
    body = "De backend is niet bereikbaar. Controleer de URL en je internetverbinding.";
  } else if (conn.state === "error") {
    show = true;
    title = "Backendfout";
    body = conn.message || "De backend gaf een fout terug.";
  }

  banner.classList.toggle("hidden", !show);
  banner.classList.toggle("isNeutral", neutral);
  if (show) {
    $("noticeTitle").textContent = title;
    $("noticeBody").textContent = body;
    $("noticeSettingsBtn").textContent = cfg.hasPassword ? "Instellingen openen" : "Instellen";
  }
}

function renderPreviewState(kind, jobId) {
  const el = ui[kind];
  const preview = previews[kind];
  const hasPreview = preview && preview.id === jobId;
  const error = previewErrors[kind] && previewErrors[kind].id === jobId ? previewErrors[kind].message : "";
  const loading = previewLoading[kind] === jobId;

  if (hasPreview) {
    if (el.preview.getAttribute("src") !== preview.dataUrl) el.preview.src = preview.dataUrl;
    el.preview.classList.remove("hidden");
    el.sheet.classList.remove("hidden");
    el.sheetBadge.classList.remove("hidden");
    updateCardPreview(kind);
    el.skeleton.classList.add("hidden");
    el.previewError.classList.add("hidden");
    el.previewEmpty.classList.add("hidden");
    return;
  }

  el.sheet.classList.add("hidden");
  el.sheetBadge.classList.add("hidden");
  el.preview.classList.add("hidden");
  el.preview.removeAttribute("src");

  if (loading) {
    el.skeleton.classList.remove("hidden");
    el.previewError.classList.add("hidden");
    el.previewEmpty.classList.add("hidden");
  } else if (error) {
    el.skeleton.classList.add("hidden");
    el.previewError.classList.remove("hidden");
    el.previewErrorText.textContent = error;
    el.previewEmpty.classList.add("hidden");
  } else {
    el.skeleton.classList.add("hidden");
    el.previewError.classList.add("hidden");
    el.previewEmpty.classList.remove("hidden");
  }
}

function ensurePreview(kind, jobId) {
  if (previews[kind] && previews[kind].id === jobId) return;
  if (previewLoading[kind] === jobId) return;
  if (previewErrors[kind] && previewErrors[kind].id === jobId) return;

  previewLoading[kind] = jobId;
  renderPreviewState(kind, jobId);

  api
    .getPreview(kind, jobId)
    .then((result) => {
      if (!state || !state.jobs[kind] || state.jobs[kind].id !== jobId) {
        if (previewLoading[kind] === jobId) previewLoading[kind] = null;
        return;
      }
      if (result && result.ok) {
        previews[kind] = { id: jobId, dataUrl: result.dataUrl };
        previewErrors[kind] = null;
      } else {
        previewErrors[kind] = {
          id: jobId,
          message: (result && result.error) || "Voorbeeld niet beschikbaar.",
        };
      }
      previewLoading[kind] = null;
      renderJob(kind, state.jobs[kind]);
    })
    .catch(() => {
      if (!state || !state.jobs[kind] || state.jobs[kind].id !== jobId) {
        if (previewLoading[kind] === jobId) previewLoading[kind] = null;
        return;
      }
      previewErrors[kind] = { id: jobId, message: "Voorbeeld niet beschikbaar." };
      previewLoading[kind] = null;
      renderJob(kind, state.jobs[kind]);
    });
}

function renderJob(kind, job) {
  const el = ui[kind];
  const cfg = state.config;

  if (!job) {
    el.empty.classList.remove("hidden");
    el.body.classList.add("hidden");
    el.badge.classList.add("hidden");
    previews[kind] = null;
    previewErrors[kind] = null;
    previewLoading[kind] = null;
    if (printSettingsOpen) updateDrawerPreviews();
    return;
  }

  el.empty.classList.add("hidden");
  el.body.classList.remove("hidden");
  el.order.textContent = job.orderNumber;
  el.meta.textContent = `Opdracht #${job.id} · ${fmtTime(job.createdAt)}`;

  const badge = badgeFor(job);
  el.badge.textContent = badge.text;
  el.badge.className = `badge ${badge.className}`;
  el.badge.title = job.statusMessage || "";
  el.badge.classList.remove("hidden");

  const printer = kind === "invoice" ? cfg.invoicePrinter : cfg.labelPrinter;
  el.printerInfo.textContent = `Printer: ${printer || "nog niet gekozen"}`;
  el.printerInfo.classList.toggle("isMissing", !printer);

  const busy = job.status === "printing" || job.status === "opening";
  const canPrint = Boolean(cfg.hasPassword && printer && !busy);
  el.printBtn.disabled = !canPrint;
  if (!printer) el.printBtn.title = "Kies eerst een printer in de instellingen.";
  else if (!cfg.hasPassword) el.printBtn.title = "Vul eerst het adminwachtwoord in.";
  else if (busy) el.printBtn.title = "Deze opdracht wordt al verwerkt.";
  else el.printBtn.removeAttribute("title");

  const printLabel = el.printBtn.querySelector(".btnLabel");
  if (printLabel) {
    printLabel.textContent = busy
      ? "Bezig..."
      : job.status === "printed" || job.status === "error"
        ? "Opnieuw printen"
        : kind === "label"
          ? "Label printen"
          : "Factuur printen";
  }

  const useChrome = Boolean(cfg.openInChrome && cfg.openInChrome[kind]);
  el.openBtn.textContent = useChrome ? "Open in Chrome" : "Open PDF";
  el.openBtn.disabled = !cfg.hasPassword || busy;

  const showError = job.status === "error" && Boolean(job.statusMessage);
  el.statusError.classList.toggle("hidden", !showError);
  if (showError) el.statusError.textContent = job.statusMessage;

  renderPreviewState(kind, job.id);
  ensurePreview(kind, job.id);
  if (printSettingsOpen) updateDrawerPreviews();
}

function renderActivity(events) {
  const list = $("activityList");
  const safeEvents = Array.isArray(events) ? events : [];
  list.replaceChildren();
  $("activityCount").textContent = String(safeEvents.length);

  if (!safeEvents.length) {
    const empty = document.createElement("li");
    empty.className = "activityEmpty";
    empty.textContent = "Nog geen activiteit.";
    list.appendChild(empty);
    return;
  }

  for (const event of safeEvents) {
    const item = document.createElement("li");
    item.className = "activityItem";
    if (event.tone) item.dataset.tone = event.tone;

    const time = document.createElement("span");
    time.className = "activityTime";
    time.textContent = fmtTime(event.time);

    const text = document.createElement("span");
    text.className = "activityText";
    text.textContent = event.text || "";

    item.append(time, text);
    list.appendChild(item);
  }
}

function chromeSummary(cfg) {
  const names = [];
  if (cfg.openInChrome && cfg.openInChrome.invoice) names.push("factuur");
  if (cfg.openInChrome && cfg.openInChrome.label) names.push("label");
  return names;
}

function renderFooter() {
  const cfg = state.config;
  const autoReady = cfg.autoPrint && cfg.invoicePrinter && cfg.labelPrinter;
  const names = chromeSummary(cfg);
  if (names.length) {
    $("bottomAuto").textContent = `Open in Chrome: ${names.join(" + ")}${cfg.autoPrint ? " · printen aan" : ""}`;
    $("bottomAutoDot").classList.remove("off");
  } else {
    $("bottomAuto").textContent = !cfg.autoPrint
      ? "Handmatig printen"
      : autoReady
        ? "Automatisch printen actief"
        : "Automatisch printen — kies printers";
    $("bottomAutoDot").classList.toggle("off", !autoReady);
  }
  $("bottomPrinters").textContent = `Factuur: ${cfg.invoicePrinter || "—"} · Label: ${cfg.labelPrinter || "—"}`;
}

function applyState(next) {
  if (!next) return;
  state = next;
  const backendChanged = lastBackendUrl !== null && lastBackendUrl !== state.config.backendUrl;
  if (backendChanged) {
    previews = { invoice: null, label: null };
    previewErrors = { invoice: null, label: null };
    previewLoading = { invoice: null, label: null };
  }
  lastBackendUrl = state.config.backendUrl;

  setConnectionUI(state.connection);
  updateNotice();

  const chromeNames = chromeSummary(state.config);
  $("autoSummary").textContent = !state.config.hasPassword
    ? "Niet ingesteld"
    : chromeNames.length
      ? `Open in Chrome: ${chromeNames.join(" + ")}`
      : state.config.autoPrint
        ? "Automatisch printen aan"
        : "Handmatig printen";
  $("lastCheck").textContent = state.connection.lastCheckedAt
    ? `Laatst gecontroleerd ${fmtTime(state.connection.lastCheckedAt)}`
    : "Nog niet gecontroleerd";

  renderJob("invoice", state.jobs.invoice);
  renderJob("label", state.jobs.label);
  renderActivity(state.events);
  renderFooter();

  if (settingsOpen) {
    updatePasswordHint();
    updateTestButtonState();
  }
}

function showToast(message, tone = "info", duration = 3800) {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = `toast isVisible${tone === "error" ? " isError" : tone === "success" ? " isSuccess" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("isVisible");
  }, duration);
}

function hideSettingsError() {
  const box = $("settingsError");
  box.textContent = "";
  box.classList.add("hidden");
}

function showSettingsError(message) {
  const box = $("settingsError");
  box.textContent = message;
  box.classList.remove("hidden");
}

function updatePasswordHint() {
  const hint = $("passwordHint");
  const cfg = state && state.config;
  if (!cfg) {
    hint.textContent = "";
    return;
  }
  if (cfg.hasPassword && cfg.passwordStored) {
    hint.textContent = "Het wachtwoord is versleuteld opgeslagen. Laat dit veld leeg om het huidige wachtwoord te houden.";
    hint.className = "fieldHint";
  } else if (cfg.hasPassword && !cfg.passwordStored) {
    hint.textContent = "Het wachtwoord is alleen actief in deze sessie. Op dit systeem is geen versleutelde opslag beschikbaar.";
    hint.className = "fieldHint isWarning";
  } else {
    hint.textContent = "Het adminwachtwoord wordt versleuteld opgeslagen en alleen gebruikt voor de printwachtrij.";
    hint.className = "fieldHint";
  }
}

function updatePrinterHint() {
  const hint = $("printerHint");
  if (printersLoading) {
    hint.textContent = "Printers laden...";
    hint.className = "fieldHint";
    return;
  }
  if (printersError) {
    hint.textContent = `Printers ophalen mislukt: ${printersError}`;
    hint.className = "fieldHint isError";
    return;
  }
  if (!printers.length) {
    hint.textContent = "Geen printers gevonden. Voeg eerst een printer toe in je systeeminstellingen en klik op Printers vernieuwen.";
    hint.className = "fieldHint isWarning";
    return;
  }
  hint.textContent = "Kies voor elk document de juiste printer.";
  hint.className = "fieldHint";
}

function fillPrinterSelect(select, currentValue) {
  select.replaceChildren();

  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = printers.length ? "— Kies een printer —" : "— Geen printers gevonden —";
  select.appendChild(empty);

  const list = printers.slice();
  if (currentValue && !list.some((p) => p.name === currentValue)) {
    list.unshift({
      name: currentValue,
      displayName: `${currentValue} (niet gevonden)`,
      isDefault: false,
      missing: true,
    });
  }

  for (const printer of list) {
    const option = document.createElement("option");
    option.value = printer.name;
    option.textContent = `${printer.displayName || printer.name}${printer.isDefault ? " (standaard)" : ""}`;
    select.appendChild(option);
  }

  select.value = currentValue && list.some((p) => p.name === currentValue) ? currentValue : "";
}

function renderPrinterSelects(values) {
  const invoiceValue = values ? values.invoice : $("settingsInvoicePrinter").value;
  const labelValue = values ? values.label : $("settingsLabelPrinter").value;
  fillPrinterSelect($("settingsInvoicePrinter"), invoiceValue);
  fillPrinterSelect($("settingsLabelPrinter"), labelValue);
  updatePrinterHint();
}

function updateTestButtonState() {
  const btn = $("sendTestBtn");
  if (!btn) return;
  const cfg = state?.config;
  const connected = state?.connection?.state === "connected";
  btn.disabled = testing || !cfg?.hasPassword || !connected;
  btn.title = btn.disabled && !testing ? "Sla de verbinding op en wacht tot de wachtrij verbonden is." : "";
  if (cfg) {
    const destination = (kind, printer) => {
      if (cfg.openInChrome?.[kind]) return "Chrome (PDF)";
      if (!cfg.autoPrint) return "blijft in de wachtrij";
      return printer || "geen printer gekozen";
    };
    $("testDestinations").textContent =
      `Factuur → ${destination("invoice", cfg.invoicePrinter)} · PostNL-label → ${destination("label", cfg.labelPrinter)}`;
  }
}

async function loadPrinters() {
  if (printersLoading) return;
  printersLoading = true;
  printersError = "";
  $("refreshPrintersBtn").disabled = true;
  if (settingsOpen) renderPrinterSelects();

  try {
    const result = await api.listPrinters();
    if (result && result.ok) {
      printers = Array.isArray(result.printers) ? result.printers : [];
    } else {
      printers = [];
      printersError = (result && result.error) || "onbekende fout";
    }
  } catch {
    printers = [];
    printersError = "onbekende fout";
  } finally {
    printersLoading = false;
    $("refreshPrintersBtn").disabled = false;
    if (settingsOpen) renderPrinterSelects();
  }
}

function populateSettings() {
  if (!state) return;
  const cfg = state.config;
  $("settingsBackendUrl").value = cfg.backendUrl || "";
  $("settingsPassword").value = "";
  $("settingsPassword").placeholder = cfg.hasPassword
    ? "Laat leeg om huidig wachtwoord te houden"
    : "Adminwachtwoord";
  updatePasswordHint();
  $("settingsAutoPrint").checked = Boolean(cfg.autoPrint);
  $("settingsProductionOrders").checked = cfg.productionOrders === true;
  $("settingsOpenInChromeInvoice").checked = Boolean(cfg.openInChrome && cfg.openInChrome.invoice);
  $("settingsOpenInChromeLabel").checked = Boolean(cfg.openInChrome && cfg.openInChrome.label);
  $("settingsAutoStart").checked = Boolean(cfg.autoStart);
  renderPrinterSelects({ invoice: cfg.invoicePrinter || "", label: cfg.labelPrinter || "" });
  updateTestButtonState();
  hideSettingsError();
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

const PREVIEW_PAPER_MM = {
  invoice: {
    A4: [210, 297],
    A5: [148, 210],
    A6: [105, 148],
    Letter: [215.9, 279.4],
    Legal: [215.9, 355.6],
  },
  label: {
    "100x150": [100, 150],
    "4x6": [101.6, 152.4],
    A6: [105, 148],
  },
};
const PREVIEW_DEFAULT_BASE = { invoice: [210, 297], label: [150, 100] };
const PREVIEW_NATURAL_LANDSCAPE = { invoice: false, label: true };

function previewRoundMm(value) {
  return String(Math.round(Number(value) * 10) / 10);
}

function resolvePreviewSheet(kind, rawSettings) {
  const defaults = defaultPrintSettings()[kind];
  const settings = Object.assign({}, defaults, rawSettings || {});
  const rotation = kind === "label" ? Number(settings.rotation) || 0 : 0;
  const naturalLandscape = rotation % 180 ? !PREVIEW_NATURAL_LANDSCAPE[kind] : PREVIEW_NATURAL_LANDSCAPE[kind];
  const minMm = kind === "invoice" ? 50 : 20;
  const maxMm = kind === "invoice" ? 500 : 300;
  let base;
  if (settings.paperSize === "custom") {
    const width = Number(settings.customWidthMm);
    const height = Number(settings.customHeightMm);
    base = [
      width >= minMm && width <= maxMm ? width : defaults.customWidthMm,
      height >= minMm && height <= maxMm ? height : defaults.customHeightMm,
    ];
  } else if (settings.paperSize === "default") {
    base = PREVIEW_DEFAULT_BASE[kind].slice();
  } else {
    base = (PREVIEW_PAPER_MM[kind][settings.paperSize] || PREVIEW_DEFAULT_BASE[kind]).slice();
  }

  const explicit = settings.orientation === "portrait" || settings.orientation === "landscape";
  let width;
  let height;
  if (!explicit) {
    if (settings.paperSize === "custom" || settings.paperSize === "default") {
      width = base[0];
      height = base[1];
    } else if (naturalLandscape) {
      width = Math.max(base[0], base[1]);
      height = Math.min(base[0], base[1]);
    } else {
      width = Math.min(base[0], base[1]);
      height = Math.max(base[0], base[1]);
    }
  } else if (settings.orientation === "landscape") {
    width = Math.max(base[0], base[1]);
    height = Math.min(base[0], base[1]);
  } else {
    width = Math.min(base[0], base[1]);
    height = Math.max(base[0], base[1]);
  }

  const duplex = kind === "invoice" && ["default", "simplex", "longEdge", "shortEdge"].includes(settings.duplex)
    ? settings.duplex
    : "default";
  return {
    width,
    height,
    paperSize: settings.paperSize,
    orientation: explicit ? settings.orientation : "auto",
    rotation,
    duplex,
    printDensity: kind === "label" && [50, 60, 70, 80, 90, 100].includes(Number(settings.printDensity))
      ? Number(settings.printDensity)
      : 100,
    copies: Math.min(10, Math.max(1, Math.round(Number(settings.copies) || 1))),
    customWidthMm: Number(settings.customWidthMm),
    customHeightMm: Number(settings.customHeightMm),
    isLandscape: width > height,
  };
}

function previewSummary(kind, sheet) {
  const paperNames = {
    invoice: { A4: "A4", A5: "A5", A6: "A6", Letter: "Letter", Legal: "Legal" },
    label: { default: "Printerstandaard", "100x150": "10×15 cm", "4x6": "4×6 inch", A6: "A6" },
  };
  const paper = sheet.paperSize === "custom"
    ? `Aangepast ${previewRoundMm(sheet.customWidthMm)}×${previewRoundMm(sheet.customHeightMm)} mm`
    : (paperNames[kind][sheet.paperSize] || "Papier");
  const auto = sheet.orientation === "auto";
  const orientationShort = auto ? "Auto" : sheet.isLandscape ? "Liggend" : "Staand";
  const orientationLong = auto
    ? `Automatisch (${sheet.isLandscape ? "liggend" : "staand"})`
    : orientationShort;
  const duplexNames = {
    simplex: "eenzijdig",
    longEdge: "dubbelzijdig lange zijde",
    shortEdge: "dubbelzijdig korte zijde",
  };
  const duplexShort = { simplex: "eenzijdig", longEdge: "dubbelzijdig lang", shortEdge: "dubbelzijdig kort" };
  const parts = [paper, orientationShort, `${sheet.copies}×`];
  const longParts = [
    paper,
    orientationLong,
    sheet.copies === 1 ? "1 exemplaar" : `${sheet.copies} exemplaren`,
    `${previewRoundMm(sheet.width)} × ${previewRoundMm(sheet.height)} mm`,
  ];
  if (kind === "invoice" && duplexNames[sheet.duplex]) {
    parts.push(duplexShort[sheet.duplex]);
    longParts.push(duplexNames[sheet.duplex]);
  }
  if (kind === "label" && sheet.printDensity < 100) {
    parts.push(`druk ${sheet.printDensity}%`);
    longParts.push(`Printdichtheid ${sheet.printDensity}%`);
  }
  return { short: parts.join(" · "), long: longParts.join(" · ") };
}

function renderSheetInto(kind, settings, dataUrl, elements, availableWidth, availableHeight) {
  const sheet = resolvePreviewSheet(kind, settings);
  const safeWidth = Math.max(24, availableWidth);
  const safeHeight = Math.max(24, availableHeight);
  const scale = Math.min(safeWidth / sheet.width, safeHeight / sheet.height);
  const pxWidth = Math.max(18, Math.floor(sheet.width * scale));
  const pxHeight = Math.max(18, Math.floor(sheet.height * scale));
  elements.sheet.style.width = `${pxWidth}px`;
  elements.sheet.style.height = `${pxHeight}px`;
  elements.sheet.classList.toggle("hasCopies", sheet.copies > 1);

  const angle = sheet.rotation || (sheet.isLandscape !== PREVIEW_NATURAL_LANDSCAPE[kind] ? 90 : 0);
  const rotate = angle % 180 !== 0;
  elements.page.style.width = `${rotate ? pxHeight : pxWidth}px`;
  elements.page.style.height = `${rotate ? pxWidth : pxHeight}px`;
  elements.page.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;

  if (dataUrl) {
    if (elements.img.getAttribute("src") !== dataUrl) elements.img.src = dataUrl;
    elements.img.classList.remove("hidden");
    if (elements.fallback) elements.fallback.classList.add("hidden");
  } else {
    elements.img.classList.add("hidden");
    elements.img.removeAttribute("src");
    if (elements.fallback) elements.fallback.classList.remove("hidden");
  }

  const summary = previewSummary(kind, sheet);
  if (elements.meta) {
    elements.meta.textContent = summary.short;
    elements.meta.title = summary.long;
  }
  return summary;
}

function updateCardPreview(kind) {
  if (!state) return;
  const el = ui[kind];
  const job = state.jobs && state.jobs[kind];
  const preview = previews[kind];
  if (!job || !preview || preview.id !== job.id || !el.frame || !el.sheet) return;
  const settings = (state.config.printSettings && state.config.printSettings[kind]) || defaultPrintSettings()[kind];
  renderSheetInto(
    kind,
    settings,
    preview.dataUrl,
    { sheet: el.sheet, page: el.sheetPage, img: el.preview, fallback: null, meta: el.sheetBadge },
    el.frame.clientWidth - 28,
    el.frame.clientHeight - 28
  );
}

function readPrintSettingsForm() {
  return {
    invoice: {
      paperSize: $("printInvoicePaper").value,
      customWidthMm: Number($("printInvoiceWidth").value),
      customHeightMm: Number($("printInvoiceHeight").value),
      orientation: $("printInvoiceOrientation").value,
      duplex: $("printInvoiceDuplex").value,
      copies: Number($("printInvoiceCopies").value),
    },
    label: {
      paperSize: $("printLabelPaper").value,
      customWidthMm: Number($("printLabelWidth").value),
      customHeightMm: Number($("printLabelHeight").value),
      orientation: $("printLabelOrientation").value,
      rotation: Number($("printLabelRotation").value),
      printDensity: Number($("printLabelDensity").value),
      copies: Number($("printLabelCopies").value),
    },
  };
}

function updateDrawerPreviews() {
  if (!printSettingsOpen) return;
  const draft = readPrintSettingsForm();
  const kinds = [
    ["invoice", "drawerInvoice"],
    ["label", "drawerLabel"],
  ];
  for (const [kind, prefix] of kinds) {
    const stage = $(`${prefix}Stage`);
    const sheet = $(`${prefix}Sheet`);
    const page = $(`${prefix}SheetPage`);
    const img = $(`${prefix}Image`);
    const fallback = $(`${prefix}Fallback`);
    const meta = $(`${prefix}Meta`);
    if (!stage || !sheet || !page || !img || !meta) continue;
    const job = state && state.jobs ? state.jobs[kind] : null;
    const preview = previews[kind];
    const dataUrl = job && preview && preview.id === job.id ? preview.dataUrl : null;
    renderSheetInto(
      kind,
      draft[kind],
      dataUrl,
      { sheet, page, img, fallback, meta },
      stage.clientWidth - 16,
      stage.clientHeight - 16
    );
  }
}

function hidePrintSettingsError() {
  const box = $("printSettingsError");
  box.textContent = "";
  box.classList.add("hidden");
}

function showPrintSettingsError(message) {
  const box = $("printSettingsError");
  box.textContent = message;
  box.classList.remove("hidden");
}

function toggleCustomSizeRows() {
  $("printInvoiceCustom").classList.toggle("hidden", $("printInvoicePaper").value !== "custom");
  $("printLabelCustom").classList.toggle("hidden", $("printLabelPaper").value !== "custom");
}

function populatePrintSettings() {
  const stored = (state && state.config.printSettings) || defaultPrintSettings();
  const defaults = defaultPrintSettings();
  const inv = stored.invoice || defaults.invoice;
  const lab = stored.label || defaults.label;

  $("printInvoicePaper").value = inv.paperSize || defaults.invoice.paperSize;
  $("printInvoiceWidth").value = inv.customWidthMm ?? defaults.invoice.customWidthMm;
  $("printInvoiceHeight").value = inv.customHeightMm ?? defaults.invoice.customHeightMm;
  $("printInvoiceOrientation").value = inv.orientation || defaults.invoice.orientation;
  $("printInvoiceDuplex").value = inv.duplex || defaults.invoice.duplex;
  $("printInvoiceCopies").value = inv.copies || defaults.invoice.copies;

  $("printLabelPaper").value = lab.paperSize || defaults.label.paperSize;
  $("printLabelWidth").value = lab.customWidthMm ?? defaults.label.customWidthMm;
  $("printLabelHeight").value = lab.customHeightMm ?? defaults.label.customHeightMm;
  $("printLabelOrientation").value = lab.orientation || defaults.label.orientation;
  $("printLabelRotation").value = String(lab.rotation || 0);
  $("printLabelDensity").value = String(lab.printDensity || defaults.label.printDensity);
  $("printLabelCopies").value = lab.copies || defaults.label.copies;

  toggleCustomSizeRows();
  hidePrintSettingsError();
  requestAnimationFrame(updateDrawerPreviews);
}

function openPrintSettings() {
  if (settingsOpen) closeSettings();
  printSettingsOpen = true;
  populatePrintSettings();
  $("printDrawer").classList.add("isOpen");
  $("printDrawer").setAttribute("aria-hidden", "false");
  $("overlay").classList.add("isOpen");
  $("overlay").setAttribute("aria-hidden", "false");
  requestAnimationFrame(updateDrawerPreviews);
  setTimeout(() => $("printInvoicePaper").focus(), 180);
}

function closePrintSettings() {
  printSettingsOpen = false;
  $("printDrawer").classList.remove("isOpen");
  $("printDrawer").setAttribute("aria-hidden", "true");
  $("overlay").classList.remove("isOpen");
  $("overlay").setAttribute("aria-hidden", "true");
  hidePrintSettingsError();
}

async function handleSavePrintSettings(event) {
  event.preventDefault();
  if (savingPrint) return;
  hidePrintSettingsError();

  const invoicePaper = $("printInvoicePaper").value;
  const labelPaper = $("printLabelPaper").value;
  const invoiceWidth = Number($("printInvoiceWidth").value);
  const invoiceHeight = Number($("printInvoiceHeight").value);
  const labelWidth = Number($("printLabelWidth").value);
  const labelHeight = Number($("printLabelHeight").value);

  if (
    invoicePaper === "custom" &&
    (!(invoiceWidth >= 50 && invoiceWidth <= 500) || !(invoiceHeight >= 50 && invoiceHeight <= 500))
  ) {
    showPrintSettingsError("Vul voor de factuur een breedte en hoogte in tussen 50 en 500 mm.");
    return;
  }
  if (
    labelPaper === "custom" &&
    (!(labelWidth >= 20 && labelWidth <= 300) || !(labelHeight >= 20 && labelHeight <= 300))
  ) {
    showPrintSettingsError("Vul voor het label een breedte en hoogte in tussen 20 en 300 mm.");
    return;
  }

  const copies = (value) => Math.min(10, Math.max(1, Math.round(Number(value) || 1)));
  savingPrint = true;
  setButtonBusy($("savePrintSettingsBtn"), true, "Opslaan...");
  try {
    const result = await api.savePrintSettings({
      invoice: {
        paperSize: invoicePaper,
        customWidthMm: invoiceWidth || 210,
        customHeightMm: invoiceHeight || 297,
        orientation: $("printInvoiceOrientation").value,
        duplex: $("printInvoiceDuplex").value,
        copies: copies($("printInvoiceCopies").value),
      },
      label: {
        paperSize: labelPaper,
        customWidthMm: labelWidth || 100,
        customHeightMm: labelHeight || 150,
        orientation: $("printLabelOrientation").value,
        rotation: Number($("printLabelRotation").value),
        printDensity: Number($("printLabelDensity").value),
        copies: copies($("printLabelCopies").value),
      },
    });
    if (!result || !result.ok) {
      showPrintSettingsError((result && result.error) || "Opslaan mislukt.");
      return;
    }
    if (result.state) applyState(result.state);
    closePrintSettings();
    showToast("Printinstellingen opgeslagen.", "success");
  } catch {
    showPrintSettingsError("Opslaan mislukt. Probeer het opnieuw.");
  } finally {
    savingPrint = false;
    setButtonBusy($("savePrintSettingsBtn"), false, "Opslaan");
  }
}

function openSettings() {
  if (printSettingsOpen) closePrintSettings();
  settingsOpen = true;
  populateSettings();
  $("settingsDrawer").classList.add("isOpen");
  $("settingsDrawer").setAttribute("aria-hidden", "false");
  $("overlay").classList.add("isOpen");
  $("overlay").setAttribute("aria-hidden", "false");
  void loadPrinters();
  setTimeout(() => $("settingsBackendUrl").focus(), 180);
}

function closeSettings() {
  settingsOpen = false;
  $("settingsPassword").value = "";
  $("settingsDrawer").classList.remove("isOpen");
  $("settingsDrawer").setAttribute("aria-hidden", "true");
  $("overlay").classList.remove("isOpen");
  $("overlay").setAttribute("aria-hidden", "true");
  hideSettingsError();
  $("sendTestStatus").textContent = "";
  $("sendTestStatus").className = "fieldHint";
}

function setButtonBusy(button, busy, label) {
  if (!button) return;
  button.disabled = busy;
  const span = button.querySelector(".btnLabel");
  if (span && label) span.textContent = label;
}

async function handleSave(event) {
  event.preventDefault();
  if (saving) return;
  hideSettingsError();

  const backendUrl = $("settingsBackendUrl").value.trim();
  const password = $("settingsPassword").value;
  if (!backendUrl) {
    showSettingsError("Vul de backend-URL in.");
    $("settingsBackendUrl").focus();
    return;
  }
  if (!password && !(state && state.config.hasPassword)) {
    showSettingsError("Vul het adminwachtwoord in.");
    $("settingsPassword").focus();
    return;
  }

  saving = true;
  setButtonBusy($("saveSettingsBtn"), true, "Opslaan...");
  try {
    const result = await api.saveConfig({
      backendUrl,
      password,
      invoicePrinter: $("settingsInvoicePrinter").value,
      labelPrinter: $("settingsLabelPrinter").value,
      autoPrint: $("settingsAutoPrint").checked,
      productionOrders: $("settingsProductionOrders").checked,
      openInChrome: {
        invoice: $("settingsOpenInChromeInvoice").checked,
        label: $("settingsOpenInChromeLabel").checked,
      },
      autoStart: $("settingsAutoStart").checked,
    });

    if (!result || !result.ok) {
      showSettingsError((result && result.error) || "Opslaan mislukt.");
      return;
    }

    if (result.state) applyState(result.state);
    const passwordNotStored = Boolean(password) && result.passwordStored === false;
    closeSettings();
    if (passwordNotStored) {
      showToast(
        "Instellingen opgeslagen. Het wachtwoord geldt alleen voor deze sessie; versleutelde opslag is niet beschikbaar.",
        "error",
        6500
      );
    } else {
      showToast("Instellingen opgeslagen.", "success");
    }
  } catch {
    showSettingsError("Opslaan mislukt. Probeer het opnieuw.");
  } finally {
    saving = false;
    setButtonBusy($("saveSettingsBtn"), false, "Instellingen opslaan");
  }
}

async function handlePrint(kind) {
  const job = state && state.jobs[kind];
  if (!job) return;
  const cfg = state.config;
  const printer = kind === "invoice" ? cfg.invoicePrinter : cfg.labelPrinter;
  if (!printer) {
    showToast("Kies eerst een printer in de instellingen.", "error");
    openSettings();
    return;
  }

  const button = ui[kind].printBtn;
  button.disabled = true;
  try {
    const result = await api.printJob(kind, job.id);
    if (!result || !result.ok) {
      showToast((result && result.error) || "Printen mislukt.", "error");
    } else {
      showToast(`${jobLabel(kind)} ${job.orderNumber} is geprint.`, "success");
    }
  } catch {
    showToast("Printen mislukt. Probeer het opnieuw.", "error");
  }
  try {
    applyState(await api.getState());
  } catch {
    // De volgende poll of state-update herstelt de weergave.
  }
}

async function handleOpen(kind) {
  const job = state && state.jobs[kind];
  if (!job) return;
  try {
    const result = await api.openPdf(kind, job.id);
    if (!result || !result.ok) {
      showToast((result && result.error) || "PDF openen mislukt.", "error");
    }
  } catch {
    showToast("PDF openen mislukt.", "error");
  }
}

async function refreshNow() {
  const button = $("refreshBtn");
  button.classList.add("isSpinning");
  button.disabled = true;
  try {
    const fresh = await api.refresh();
    if (fresh) applyState(fresh);
  } catch {
    showToast("Vernieuwen mislukt.", "error");
  } finally {
    button.classList.remove("isSpinning");
    button.disabled = false;
  }
}

async function handleSendTest() {
  if (testing) return;
  testing = true;
  updateTestButtonState();
  const status = $("sendTestStatus");
  status.className = "fieldHint";
  status.textContent = "Bezig met testbestelling aanmaken...";

  try {
    const result = await api.sendTestOrder();
    if (!result || !result.ok) {
      status.textContent = (result && result.error) || "Testbestelling mislukt.";
      status.className = "fieldHint isError";
      showToast(status.textContent, "error");
      return;
    }
    status.textContent = `Testbestelling ${result.orderNumber} aangemaakt.`;
    status.className = "fieldHint";
    showToast(`Testbestelling ${result.orderNumber} is aangemaakt.`, "success");
  } catch {
    status.textContent = "Testbestelling mislukt.";
    status.className = "fieldHint isError";
    showToast("Testbestelling mislukt.", "error");
  } finally {
    testing = false;
    updateTestButtonState();
  }
}

function bindEvents() {
  $("refreshBtn").addEventListener("click", refreshNow);
  $("settingsBtn").addEventListener("click", openSettings);
  $("noticeSettingsBtn").addEventListener("click", openSettings);
  $("closeSettingsBtn").addEventListener("click", closeSettings);
  $("cancelSettingsBtn").addEventListener("click", closeSettings);
  $("settingsForm").addEventListener("submit", handleSave);
  $("printSettingsBtn").addEventListener("click", openPrintSettings);
  $("closePrintSettingsBtn").addEventListener("click", closePrintSettings);
  $("cancelPrintSettingsBtn").addEventListener("click", closePrintSettings);
  $("printSettingsForm").addEventListener("submit", handleSavePrintSettings);
  $("printInvoicePaper").addEventListener("change", toggleCustomSizeRows);
  $("printLabelPaper").addEventListener("change", toggleCustomSizeRows);
  $("printSettingsForm").addEventListener("input", updateDrawerPreviews);
  $("printSettingsForm").addEventListener("change", () => {
    toggleCustomSizeRows();
    updateDrawerPreviews();
  });
  let previewResizeFrame = null;
  window.addEventListener("resize", () => {
    if (previewResizeFrame) cancelAnimationFrame(previewResizeFrame);
    previewResizeFrame = requestAnimationFrame(() => {
      previewResizeFrame = null;
      if (!state) return;
      updateCardPreview("invoice");
      updateCardPreview("label");
      if (printSettingsOpen) updateDrawerPreviews();
    });
  });
  $("overlay").addEventListener("click", () => {
    if (printSettingsOpen) closePrintSettings();
    else if (settingsOpen) closeSettings();
  });
  $("refreshPrintersBtn").addEventListener("click", () => void loadPrinters());
  $("sendTestBtn").addEventListener("click", () => void handleSendTest());


  for (const kind of ["invoice", "label"]) {
    ui[kind].printBtn.addEventListener("click", () => void handlePrint(kind));
    ui[kind].openBtn.addEventListener("click", () => void handleOpen(kind));
    ui[kind].previewRetry.addEventListener("click", () => {
      previewErrors[kind] = null;
      if (state && state.jobs[kind]) renderJob(kind, state.jobs[kind]);
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (printSettingsOpen) closePrintSettings();
    else if (settingsOpen) closeSettings();
  });
}

async function init() {
  bindEvents();

  if (!api) {
    showToast("Deze app moet als Electron-programma worden gestart.", "error", 8000);
    return;
  }

  api.onState((next) => applyState(next));
  try {
    applyState(await api.getState());
  } catch {
    showToast("Kan de appstatus niet laden.", "error");
  }
}

void init();
