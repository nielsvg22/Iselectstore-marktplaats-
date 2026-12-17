"use strict";

// Vervangt handmatig git pull + npm ci in de map print-station.
// Gebruik: npm run update (vanuit de map print-station).

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const project = path.resolve(__dirname, "..");
const repo = path.resolve(project, "..");

function git(args, options = {}) {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  }).trim();
}

function run(command, args, cwd) {
  execFileSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}

try {
  console.log("Controleren op updates...");
  const before = git(["rev-parse", "HEAD"]);
  git(["fetch", "origin", "main"]);
  try {
    git(["merge", "--ff-only", "FETCH_HEAD"]);
  } catch {
    throw new Error(
      "Bijwerken mislukt. Er staan lokale wijzigingen of je branch loopt niet gelijk met main. Maak je wijzigingen eerst af of vraag om hulp."
    );
  }
  const after = git(["rev-parse", "HEAD"]);

  if (before === after) {
    console.log("De printapp is al up to date.");
  } else {
    console.log("Printapp bijgewerkt naar de nieuwste versie.");
  }

  const changedPackages =
    before === after
      ? []
      : git(["diff", "--name-only", `${before}..${after}`, "--", "print-station/package.json", "print-station/package-lock.json"])
          .split(/\r?\n/)
          .filter(Boolean);
  const missingModules = !fs.existsSync(path.join(project, "node_modules", "electron"));

  if (changedPackages.length > 0 || missingModules) {
    console.log("Dependencies installeren...");
    run(process.platform === "win32" ? "npm.cmd" : "npm", ["ci"], project);
  }

  console.log("Klaar. Start de printapp opnieuw als hij open staat.");
} catch (error) {
  console.error(error.message || String(error));
  process.exitCode = 1;
}
