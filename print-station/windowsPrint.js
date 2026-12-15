"use strict";

// Native Windows printing via .NET (System.Drawing.Printing). Electron's
// webContents.print() ignores the chosen paper size, orientation, copies and
// duplex on Windows when a PDF is loaded in the hidden window. The app renders
// the PDF pages with PDF.js and lets Windows print them with the saved
// Printinstellingen.

const WINDOWS_PRINT_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $config = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
  Add-Type -AssemblyName System.Drawing

  $printerName = [string]$config.printerName
  $images = @($config.images | ForEach-Object { [string]$_ })
  if (-not $printerName) { throw 'Geen printer gekozen.' }
  if ($images.Count -eq 0) { throw 'Geen PDF-pagina om te printen.' }

  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.DocumentName = 'iSelectStore Printstation'
  $doc.PrintController = (New-Object System.Drawing.Printing.StandardPrintController)
  $doc.PrinterSettings.PrinterName = $printerName
  if (-not $doc.PrinterSettings.IsValid) {
    throw 'Printer niet gevonden. Controleer de printerkeuze in de instellingen.'
  }

  $copies = 1
  if ($config.copies) { $copies = [int]$config.copies }
  if ($copies -lt 1) { $copies = 1 }
  if ($copies -gt 10) { $copies = 10 }
  try {
    $doc.PrinterSettings.Copies = [int16]$copies
    if ($copies -gt 1) { $doc.PrinterSettings.Collate = $true }
  } catch { }

  $duplex = [string]$config.duplex
  if ($duplex -eq 'simplex') {
    $doc.PrinterSettings.Duplex = [System.Drawing.Printing.Duplex]::Simplex
  } elseif ($duplex -eq 'longEdge') {
    $doc.PrinterSettings.Duplex = [System.Drawing.Printing.Duplex]::Vertical
  } elseif ($duplex -eq 'shortEdge') {
    $doc.PrinterSettings.Duplex = [System.Drawing.Printing.Duplex]::Horizontal
  }

  $doc.DefaultPageSettings.Margins = (New-Object System.Drawing.Printing.Margins -ArgumentList 0, 0, 0, 0)
  $doc.DefaultPageSettings.Landscape = [bool]$config.landscape

  if (-not [bool]$config.usePrinterDefaultPaper) {
    $w = [int][Math]::Round(([double]$config.paperWidthMm / 25.4) * 100)
    $h = [int][Math]::Round(([double]$config.paperHeightMm / 25.4) * 100)
    $chosen = $null
    $flipped = $false
    try {
      foreach ($size in $doc.PrinterSettings.PaperSizes) {
        if ([Math]::Abs([int]$size.Width - $w) -le 4 -and [Math]::Abs([int]$size.Height - $h) -le 4) {
          $chosen = $size
          $flipped = $false
          break
        }
        if ([Math]::Abs([int]$size.Width - $h) -le 4 -and [Math]::Abs([int]$size.Height - $w) -le 4) {
          $chosen = $size
          $flipped = $true
          break
        }
      }
    } catch { }
    if ($null -eq $chosen) {
      $chosen = (New-Object System.Drawing.Printing.PaperSize -ArgumentList 'iSelectStore', ([int]$w), ([int]$h))
    } elseif ($flipped) {
      $doc.DefaultPageSettings.Landscape = -not [bool]$config.landscape
    }
    $doc.DefaultPageSettings.PaperSize = $chosen
  }

  $global:printImages = $images
  $global:printIndex = 0
  $doc.add_PrintPage([System.Drawing.Printing.PrintPageEventHandler]{
    param($sender, $e)
    if ($global:printIndex -ge $global:printImages.Count) {
      $e.HasMorePages = $false
      return
    }
    $path = $global:printImages[$global:printIndex]
    $img = $null
    try {
      $img = [System.Drawing.Image]::FromFile($path)
      $rect = $e.Graphics.VisibleClipBounds
      if ($rect.Width -le 0 -or $rect.Height -le 0) {
        $rect = $e.PageBounds
      }
      $scale = [Math]::Min(([double]$rect.Width / [double]$img.Width), ([double]$rect.Height / [double]$img.Height))
      $w = [single]([double]$img.Width * $scale)
      $h = [single]([double]$img.Height * $scale)
      $x = [single]([double]$rect.X + (([double]$rect.Width - [double]$w) / 2))
      $y = [single]([double]$rect.Y + (([double]$rect.Height - [double]$h) / 2))
      $e.Graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $e.Graphics.DrawImage($img, $x, $y, $w, $h)
    } finally {
      if ($null -ne $img) { $img.Dispose() }
    }
    $global:printIndex = $global:printIndex + 1
    $e.HasMorePages = ($global:printIndex -lt $global:printImages.Count)
  })

  $doc.Print()
  Write-Output 'ok'
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

function quotePowerShellSingle(value) {
  return "'" + String(value).replace(/'/g, "''") + "'";
}

function buildWindowsPrintEncodedCommand(configPath) {
  const script = `$configPath = ${quotePowerShellSingle(configPath)}\n${WINDOWS_PRINT_SCRIPT}`;
  return Buffer.from(script, "utf16le").toString("base64");
}

module.exports = { WINDOWS_PRINT_SCRIPT, buildWindowsPrintEncodedCommand };
