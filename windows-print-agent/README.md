# iSelectStore Printprogramma (Windows)

Een echt vensterprogramma (geen terminal) in de iSelectStore-huisstijl. Draait
op Twans Windows-laptop, haalt automatisch printopdrachten op bij de backend,
en opent de gebundelde PDF (factuur + verzendlabel) met het printmenu alvast
open — zonder zelf op "Afdrukken" te klikken.

**Verbetering t.o.v. de eerste testversie:** in plaats van het bestand met de
standaard PDF-viewer te openen en een toetsaanslag (Ctrl+P) te simuleren,
gebruikt deze versie Electrons eigen PDF-weergave en opent het **native**
Windows-printmenu rechtstreeks. Dat is betrouwbaarder: het hangt niet meer af
van welk venster toevallig actief is op het moment zelf.

## Bouwen tot een .exe (eenmalig, op een Windows-machine)

> Dit hoeft maar één keer, door wie dan ook met Node.js — het resultaat is
> daarna een gewone installer die Twan zelf kan draaien.

1. Zorg dat [Node.js](https://nodejs.org) (LTS) geïnstalleerd is.
2. Open een terminal in deze map (`windows-print-agent/`) en voer uit:
   ```
   npm install
   npm run dist
   ```
3. Na een paar minuten staat in de map `dist/` een bestand als
   `iSelectStore Printprogramma Setup 1.0.0.exe` — dat is de installer.

## Installeren (Twan, op zijn eigen laptop)

1. Dubbelklik de `.exe` uit `dist/`.
2. Het programma installeert zichzelf (geen vragen, "one-click") en start
   meteen op.
3. Er verschijnt een venster met het iSelectStore-logo, een status
   ("Verbonden — wachten op bestellingen") en een lege lijst met recente
   bestellingen.
4. Vink onderin **"Automatisch starten bij opstarten Windows"** aan zodat het
   programma vanzelf meedraait na een herstart — hoeft maar één keer.
5. Het venster sluiten ("X") verbergt het programma naar het systemvak
   (rechtsonder, bij de klok) — het blijft op de achtergrond actief. Via
   rechtsklik op het systemvak-icoontje kun je het weer openen of echt
   afsluiten.

## Configuratie

`config.json` zit al klaar met de juiste backend-URL en het geheime token.
Alleen aanpassen als de backend-URL ooit wijzigt:

```json
{
  "backendUrl": "https://...",
  "agentToken": "...",
  "pollIntervalMs": 4000,
  "printDialogDelayMs": 1200
}
```

## Hoe het werkt (kort)

```
[Admin-knop "Stuur testorder"]
        ↓  (later: Shopify orders/paid-webhook)
   backend maakt print_job aan (status: pending)
        ↓
   programma pollt elke ~4s: "is er iets?"
        ↓  ja
   PDF wordt opgehaald en geladen in Electrons eigen PDF-weergave
        ↓
   native Windows-printmenu opent automatisch (NIET automatisch printen)
        ↓
   backend krijgt bericht: status wordt 'opened'
        ↓
   venster toont de bestelling in "Recente bestellingen"
```

## Bekende beperkingen (eerlijk genoemd)

- Dit is nog de testversie van de hele keten: de verzendlabel-pagina in de
  PDF is een placeholder (geen echte PostNL-barcode) totdat de PostNL-API-
  koppeling er is.
- De trigger is nu nog de "Stuur testorder"-knop in het beheerpaneel, niet
  een echte binnenkomende Shopify-bestelling — die koppeling (orders/paid-
  webhook) is een vervolgstap.
- Geen automatische updates: een nieuwe versie van het programma betekent
  opnieuw `npm run dist` draaien en de nieuwe installer uitvoeren.
