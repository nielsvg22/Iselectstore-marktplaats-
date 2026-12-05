# iSelectStore print-agent (Windows)

Draait op Twans Windows-laptop. Vraagt elke paar seconden aan de backend of
er een nieuwe printopdracht klaarstaat. Zo ja: haalt de gebundelde PDF
(factuur + verzendlabel, elk een eigen pagina) op, opent 'm in de standaard
PDF-viewer, en opent daarna het printmenu (Ctrl+P) — **zonder zelf op
"Printen" te klikken**. Dat laatste klikje blijft bewust een mens.

## Eenmalige installatie

1. Installeer [Node.js](https://nodejs.org) (LTS-versie) op de laptop.
2. Kopieer deze hele map (`windows-print-agent/`) naar bijvoorbeeld
   `C:\iSelectStore\print-agent\`.
3. Kopieer `config.example.json` naar `config.json` en vul in:
   - `backendUrl`: het echte adres van de backend (vraag dit na als je het
     niet hebt — het is dezelfde server als het beheerpaneel).
   - `agentToken`: het geheime token dat erbij hoort (apart van je
     admin-wachtwoord — ook navragen/opvragen).
4. Open een terminal (cmd of PowerShell) in die map en voer eenmalig uit:
   ```
   npm install
   ```
   (dit installeert niets extra — er zijn geen dependencies — maar
   controleert of alles klopt)

## Testen (handmatig starten)

```
node agent.js
```

Laat dit venster openstaan. Zodra iemand op "Stuur testorder" klikt in het
beheerpaneel (`/admin/print-test`), verschijnt binnen enkele seconden een
PDF-venster met het printmenu erbovenop.

Stoppen: sluit het terminalvenster, of druk op `Ctrl+C`.

## Automatisch starten bij het opstarten van Windows

Zodat dit niet elke keer handmatig gestart hoeft te worden:

1. Open **Taakplanner** (Task Scheduler) via het Startmenu.
2. Kies **Taak maken...** (niet "Standaardtaak maken", die mist opties).
3. Tabblad **Algemeen**: naam "iSelectStore print-agent", vink
   "Uitvoeren ongeacht aan-/afmelding van gebruiker" NIET aan (dan werkt
   `start`/print-dialoog niet goed — het moet draaien binnen een ingelogde
   sessie zodat er een zichtbaar scherm is).
4. Tabblad **Triggers**: Nieuw → "Bij aanmelden".
5. Tabblad **Acties**: Nieuw →
   - Programma/script: `node.exe` (of het volledige pad, bijv.
     `C:\Program Files\nodejs\node.exe`)
   - Argumenten: `agent.js`
   - Starten in: `C:\iSelectStore\print-agent` (de map waar je alles
     naartoe hebt gekopieerd)
6. Opslaan.

Vanaf nu start de agent automatisch zodra Twan inlogt op Windows.

## Hoe het werkt (kort)

```
[Admin-knop "Stuur testorder"]
        ↓  (later: Shopify orders/paid-webhook)
   backend maakt print_job aan in database (status: pending)
        ↓
   agent.js pollt elke ~4s: "is er iets?"
        ↓  ja
   agent.js haalt PDF op, slaat op in %TEMP%
        ↓
   opent PDF met standaard viewer (start-commando)
        ↓
   wacht ~2,5s, stuurt Ctrl+P (opent printmenu, print NIET automatisch)
        ↓
   meldt bij backend: status wordt 'opened'
```

## Bekende beperkingen (eerlijk genoemd)

- Ctrl+P gaat naar het **actieve venster** op het moment van versturen. Als
  iemand tussendoor een ander venster aanklikt vlak voordat het printmenu
  opent, kan het printmenu in het verkeerde programma verschijnen. Voor de
  testfase is dit acceptabel; voor productie kan dit verder dichtgetimmerd
  worden (bijv. door het PDF-venster expliciet naar voren te halen vlak
  voor het versturen van Ctrl+P).
- Welke PDF-viewer opent (Edge, Acrobat, etc.) hangt af van wat op die
  laptop als standaard is ingesteld voor `.pdf`-bestanden. Ctrl+P werkt in
  vrijwel alle gangbare viewers, maar is niet 100% universeel getest.
- Dit script is niet "self-healing": als het script zelf crasht, herstart
  het niet vanzelf (Taakplanner start het alleen bij aanmelden). Voor nu
  prima voor een test; voor permanent gebruik kan dit later steviger
  gemaakt worden (bijv. automatisch herstarten bij een fout).
