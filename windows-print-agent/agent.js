// Print-agent voor Twans Windows-laptop.
//
// Poll-gebaseerd (niet een inkomende server) zodat er geen poort open hoeft
// te staan op de laptop — simpelweg elke paar seconden vragen "is er iets
// te printen?" bij de bestaande Next.js-backend.
//
// Flow per job:
//   1. GET  /api/print/pending      -> { job: { id, orderNumber, pdfUrl } } of { job: null }
//   2. GET  <pdfUrl>                -> PDF-bytes, opgeslagen in %TEMP%
//   3. Open het bestand met de standaard PDF-viewer (Windows "start")
//   4. Stuur Ctrl+P naar dat venster zodat het printmenu opent
//      (er wordt NIET automatisch op "Printen" geklikt — dat doet Twan zelf)
//   5. POST /api/print/<id>/ack     -> markeert de job als 'opened'
//
// Vereist: Node.js op de laptop (https://nodejs.org, LTS-versie).
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { exec } = require("child_process");

const config = require("./config.json");

const POLL_INTERVAL_MS = config.pollIntervalMs || 4000;
const PRINT_DIALOG_DELAY_MS = config.printDialogDelayMs || 2500;

function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

async function apiFetch(urlPath, options = {}) {
  const res = await fetch(new URL(urlPath, config.backendUrl), {
    ...options,
    headers: {
      "x-print-agent-token": config.agentToken,
      ...(options.headers || {}),
    },
  });
  return res;
}

async function checkForJob() {
  const res = await apiFetch("/api/print/pending");
  if (!res.ok) {
    log(`Fout bij ophalen printjob: HTTP ${res.status}`);
    return;
  }
  const data = await res.json();
  if (!data.job) return; // niets te doen, gewoon weer wachten

  const job = data.job;
  log(`Nieuwe printjob gevonden: #${job.id} (${job.orderNumber})`);

  try {
    const pdfRes = await apiFetch(job.pdfUrl);
    if (!pdfRes.ok) throw new Error(`PDF ophalen mislukt: HTTP ${pdfRes.status}`);
    const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());

    const filePath = path.join(os.tmpdir(), `iselectstore-print-${job.id}.pdf`);
    fs.writeFileSync(filePath, pdfBuffer);
    log(`PDF opgeslagen: ${filePath}`);

    await openPdfAndShowPrintDialog(filePath);
    await apiFetch(`/api/print/${job.id}/ack`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    log(`Job #${job.id} afgerond — printmenu geopend.`);
  } catch (err) {
    log(`Fout bij verwerken job #${job.id}: ${err.message}`);
    await apiFetch(`/api/print/${job.id}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ error: err.message }),
    }).catch(() => {});
  }
}

function openPdfAndShowPrintDialog(filePath) {
  return new Promise((resolve, reject) => {
    // "start" opent het bestand met het standaard Windows-programma voor
    // PDF's (Edge, Acrobat, etc.) — net als dubbelklikken in de Verkenner.
    exec(`start "" "${filePath}"`, { shell: "cmd.exe" }, (err) => {
      if (err) return reject(err);

      // Geef de viewer even tijd om te openen en het venster op de voorgrond
      // te krijgen, stuur dan Ctrl+P. Dit opent alleen het printmenu — er
      // wordt niet automatisch op de "Printen"-knop in dat menu geklikt.
      setTimeout(() => {
        const psCommand =
          "Add-Type -AssemblyName System.Windows.Forms; " +
          "[System.Windows.Forms.SendKeys]::SendWait('^p')";
        exec(`powershell -NoProfile -Command "${psCommand}"`, (psErr) => {
          if (psErr) return reject(psErr);
          resolve();
        });
      }, PRINT_DIALOG_DELAY_MS);
    });
  });
}

async function mainLoop() {
  log(`Print-agent gestart. Backend: ${config.backendUrl}. Poll-interval: ${POLL_INTERVAL_MS}ms.`);
  while (true) {
    try {
      await checkForJob();
    } catch (err) {
      log(`Onverwachte fout: ${err.message}`);
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
}

mainLoop();
