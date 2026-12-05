// iSelectStore Printprogramma — Electron main process.
//
// Vervangt de eerdere terminal-versie (agent.js): nu een echt vensterprogramma
// met statusweergave, systray-icoon en automatisch starten.
//
// Print-mechanisme is ook verbeterd t.o.v. de eerste test: in plaats van het
// bestand met de standaard Windows-PDF-viewer te openen en Ctrl+P te
// simuleren (kwetsbaar — hangt af van welk venster toevallig actief is),
// laadt Electron de PDF nu zelf in een onzichtbaar venster (Chromium's
// ingebouwde PDF-weergave) en opent via webContents.print() rechtstreeks het
// native Windows-printmenu. Er wordt nergens automatisch op "Afdrukken"
// geklikt — dat blijft een bewuste handeling van de gebruiker.
"use strict";

const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require("electron");
const fs = require("fs");
const path = require("path");

const CONFIG_PATH = path.join(__dirname, "config.json");
const PDF_CACHE_DIR = path.join(app.getPath("userData"), "pdf-cache");

let config = { backendUrl: "", agentToken: "", pollIntervalMs: 4000, printDialogDelayMs: 1200 };
let mainWindow = null;
let tray = null;
let pollTimer = null;
let recentJobs = []; // { id, orderNumber, status, time }

function loadConfig() {
  try {
    config = { ...config, ...JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")) };
  } catch (err) {
    sendStatus("error", `config.json niet gevonden of ongeldig: ${err.message}`);
  }
}

function sendStatus(state, message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("status-update", { state, message, jobs: recentJobs });
  }
}

function pushJob(entry) {
  recentJobs.unshift({ time: new Date().toLocaleTimeString("nl-NL"), ...entry });
  recentJobs = recentJobs.slice(0, 10);
}

async function apiFetch(urlPath, options = {}) {
  return fetch(new URL(urlPath, config.backendUrl), {
    ...options,
    headers: { "x-print-agent-token": config.agentToken, ...(options.headers || {}) },
  });
}

async function pollOnce() {
  if (!config.backendUrl || !config.agentToken) {
    sendStatus("error", "Geen backend-URL/token geconfigureerd.");
    return;
  }

  let res;
  try {
    res = await apiFetch("/api/print/pending");
  } catch (err) {
    sendStatus("disconnected", `Kan backend niet bereiken: ${err.message}`);
    return;
  }

  if (!res.ok) {
    sendStatus("disconnected", `Backend gaf HTTP ${res.status}`);
    return;
  }

  const data = await res.json();
  if (!data.job) {
    sendStatus("connected", "Wachten op bestellingen...");
    return;
  }

  const job = data.job;
  sendStatus("processing", `Bestelling ${job.orderNumber} ontvangen — PDF wordt geopend...`);

  try {
    await handlePrintJob(job);
    await apiFetch(`/api/print/${job.id}/ack`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    pushJob({ id: job.id, orderNumber: job.orderNumber, status: "Printmenu geopend" });
    sendStatus("connected", "Wachten op bestellingen...");
  } catch (err) {
    pushJob({ id: job.id, orderNumber: job.orderNumber, status: `Fout: ${err.message}` });
    await apiFetch(`/api/print/${job.id}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message }),
    }).catch(() => {});
    sendStatus("connected", "Wachten op bestellingen...");
  }
}

async function handlePrintJob(job) {
  const pdfRes = await apiFetch(job.pdfUrl);
  if (!pdfRes.ok) throw new Error(`PDF ophalen mislukt: HTTP ${pdfRes.status}`);
  const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());

  fs.mkdirSync(PDF_CACHE_DIR, { recursive: true });
  const filePath = path.join(PDF_CACHE_DIR, `order-${job.id}.pdf`);
  fs.writeFileSync(filePath, pdfBuffer);

  const pdfWindow = new BrowserWindow({
    width: 900,
    height: 1100,
    show: true, // zichtbaar zodat de gebruiker ziet welke PDF er geprint gaat worden
    title: `iSelectStore — ${job.orderNumber}`,
    icon: path.join(__dirname, "assets", "icon.ico"),
    webPreferences: { plugins: true }, // nodig voor Chromium's ingebouwde PDF-weergave
  });

  await pdfWindow.loadURL(`file://${filePath}`);

  await new Promise((resolve) => setTimeout(resolve, config.printDialogDelayMs));

  await new Promise((resolve, reject) => {
    pdfWindow.webContents.print({ silent: false, printBackground: true }, (success, errorType) => {
      // success=false betekent hier ook gewoon "gebruiker heeft op Annuleren
      // geklikt" — geen echte fout, dus niet als error behandelen.
      if (!success && errorType && errorType !== "cancelled") {
        reject(new Error(errorType));
      } else {
        resolve();
      }
    });
  });
}

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollOnce();
  pollTimer = setInterval(pollOnce, config.pollIntervalMs);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 600,
    resizable: false,
    icon: path.join(__dirname, "assets", "icon.ico"),
    title: "iSelectStore Printprogramma",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
    },
  });
  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));

  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow.webContents.send("config-info", {
      backendUrl: config.backendUrl,
      autoStart: app.getLoginItemSettings().openAtLogin,
    });
  });

  // Sluiten verbergt naar het systemvak in plaats van de app te stoppen —
  // het programma moet op de achtergrond blijven draaien om bestellingen
  // te kunnen oppikken.
  mainWindow.on("close", (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, "assets", "icon.ico"));
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip("iSelectStore Printprogramma");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Openen", click: () => mainWindow.show() },
      { type: "separator" },
      {
        label: "Afsluiten",
        click: () => {
          app.isQuitting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on("click", () => mainWindow.show());
}

ipcMain.on("set-auto-start", (_event, enabled) => {
  app.setLoginItemSettings({ openAtLogin: enabled });
});

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  createTray();
  startPolling();
});

app.on("window-all-closed", () => {
  // Bewust NIETS doen: de app blijft draaien via het systemvak, ook als het
  // venster dicht is.
});
