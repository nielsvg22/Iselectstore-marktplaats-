"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const appName = "iSelectStore Printstation";
const project = path.resolve(__dirname, "..");

function installMac(electron) {
  const bundle = path.resolve(electron, "../../..");
  const applications = path.join(os.homedir(), "Applications");
  const launcher = path.join(applications, `${appName}.app`);
  fs.mkdirSync(applications, { recursive: true });

  const script = [
    `set runtimeApp to ${JSON.stringify(bundle)}`,
    `set projectDir to ${JSON.stringify(project)}`,
    'do shell script "/usr/bin/open -n -a " & quoted form of runtimeApp & " --args " & quoted form of projectDir',
  ].join("\n");
  execFileSync("/usr/bin/osacompile", ["-o", launcher, "-e", script], { stdio: "inherit" });
  console.log(`Klaar: ${launcher}\nOpen de app vanuit je map Programma’s of sleep hem naar het Dock.`);
}

function installWindows(electron) {
  const script = String.raw`
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject WScript.Shell
$dirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))
foreach ($dir in $dirs) {
  if (-not (Test-Path -LiteralPath $dir -PathType Container)) { continue }
  $file = Join-Path $dir 'iSelectStore Printstation.lnk'
  $link = $shell.CreateShortcut($file)
  $link.TargetPath = $env:ISELECT_PRINTSTATION_ELECTRON
  $link.Arguments = '"' + $env:ISELECT_PRINTSTATION_PROJECT + '"'
  $link.WorkingDirectory = $env:ISELECT_PRINTSTATION_PROJECT
  $icon = Join-Path $env:ISELECT_PRINTSTATION_PROJECT 'assets\icon.ico'
  $link.IconLocation = "$icon,0"
  $link.Description = 'Start iSelectStore Printstation'
  $link.Save()
  Write-Output $file
}
`;
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: "inherit",
    env: { ...process.env, ISELECT_PRINTSTATION_ELECTRON: electron, ISELECT_PRINTSTATION_PROJECT: project },
  });
}

try {
  if (!["darwin", "win32"].includes(process.platform)) {
    throw new Error("Deze snelkoppeling kan alleen op macOS of Windows worden geïnstalleerd.");
  }
  const electron = require("electron");
  if (typeof electron !== "string" || !fs.existsSync(electron)) {
    throw new Error("Electron ontbreekt. Voer eerst npm ci uit in de map print-station.");
  }
  if (process.platform === "darwin") installMac(electron);
  else installWindows(electron);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
