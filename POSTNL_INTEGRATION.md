# PostNL-verzendintegratie — iSelectStore

Volledig eigen PostNL-koppeling binnen deze app (geen tweede Shopify-app,
geen wijzigingen aan de officiële PostNL-app). Mirrort de architectuur van
de bestaande factuurfunctionaliteit: een Shopify order action die dezelfde
backend aanroept als een admin-instellingenpagina.

## Architectuur

```
Shopify (Admin UI Extension "Verzenden met PostNL", admin.order-details.action.render)
        │  (Shopify id-token)
        ▼
Next.js app (dit project — Coolify)
  ├─ lib/postnl/insurance.ts        automatische verzekeringsstaffel
  ├─ lib/postnl/client.ts           PostNL Labelling API v2_2 (sandbox/productie apart)
  ├─ lib/postnl/shipment.ts         createShipmentForOrder() — idempotent, status-gated
  ├─ lib/postnl/sandboxTest.ts      sandboxtest met gesimuleerde productwaarde
  ├─ lib/postnl/settingsService.ts  postnl_settings (1 rij)
  ├─ lib/postnl/labelPreview.ts     labelPDF → PNG (pdftoppm) voor <s-image>
  ├─ lib/postnl/labelLink.ts        HMAC-signed, 600s geldige links naar label/preview
  └─ app/admin/postnl/              instellingenpagina
        │
        ▼
PostNL Labelling API v2_2 (api-sandbox.postnl.nl / api.postnl.nl, header "apikey")
```

Neon Postgres (`postnl_settings`, `postnl_shipments`, `postnl_sandbox_tests`)
bewaart configuratie, echte zendingen en sandboxtests **volledig gescheiden**
van elkaar — een sandboxtest kan nooit per ongeluk als productiezending
worden gelezen of getoond.

## Veiligheidsgaranties (letterlijk uit de opdracht)

- **Geen stille fallback.** Een zending die verzekering of een ontvangstcode
  nodig heeft maar dat niet kan krijgen, wordt nooit alsnog als gewone
  zending verstuurd — de rij krijgt `status = 'blocked'` met een reden.
- **Productie geblokkeerd tot bevestiging.** `confirm=true` (een echte,
  betaalde zending) wordt alleen uitgevoerd als `testMode = false` **en**
  de environment variable `POSTNL_PRODUCTION_RIGHTS_CONFIRMED=true` staat.
  Die variable is bewust niet gezet — zie "Openstaande PostNL-rechten".
- **Sandbox en productie volledig gescheiden.** Aparte API-sleutels
  (`POSTNL_SANDBOX_API_KEY` / `POSTNL_API_KEY`), aparte hosts
  (`api-sandbox.postnl.nl` / `api.postnl.nl`), en een `test_mode`-kolom op
  elke rij.
- **Nooit een onterechte bevestiging.** De status van verhoogde
  aansprakelijkheid/ontvangstcode blijft `requested` ("Aangevraagd") na een
  geslaagde PostNL-respons — nooit automatisch `confirmed`. Zie hieronder
  waarom.
- **API-sleutels nooit in code/frontend/logging/Git.** Alleen als
  server-side environment variables in Coolify.

## Empirisch vastgestelde PostNL-API-feiten (sandbox)

Via directe, voorzichtige sandboxaanvragen (nooit een echte betaalde
zending; `confirm=false` tenzij anders vermeld) is het volgende **hard
vastgesteld** — niet aangenomen:

1. **Foutcode 13802 bewijst dat PostNL de ontvangstcode-parameter
   daadwerkelijk verwerkt.** Een aanvraag met
   `ProductOptions: [{Characteristic:"004", Option:"020"}]` (de ontvangstcode-
   combinatie uit PostNL's eigen `postnl/postnl-magento2`-pakket,
   `isCodeAtDoor()`) maar **zonder** `Amounts` geeft geen HTTP 200, maar een
   harde `400`:
   ```json
   {"Errors":[{"Code":"13802","Description":"The parent shipment requires an insurance amount"}]}
   ```
   Dit geldt zowel bij `ProductCodeDelivery 3085` als `3087`. Een
   controleaanvraag met **geen** `ProductOptions` én **geen** `Amounts`
   (plain `3085`) geeft gewoon HTTP 200, zonder fouten. Dat isoleert de
   oorzaak eenduidig: de 004/020-combinatie activeert server-side validatie
   die een verzekerd bedrag verplicht stelt — dit is het eerste harde bewijs
   dat de parameter geen stilzwijgend genegeerd veld is.
2. **Dat is geen bewijs dat de ontvangstcode ook echt wordt toegepast op de
   zending.** Een geslaagde HTTP 200 (met `Amounts` erbij) bevat geen enkel
   veld dat bevestigt dat de ontvangstcode daadwerkelijk is geactiveerd. Het
   gegenereerde label toont in alle geteste combinaties dezelfde tekst
   ("Alleen Huisadres" / "Handtekening voor ontvangst" bij productcode 3087,
   ongeacht of 004/020 is meegestuurd) — er verschijnt nergens het woord
   "Ontvangstcode" op het label. Dat is overigens geen tegenbewijs: een
   ontvangstcode wordt normaliter apart naar de ontvanger ge-sms't/gemaild,
   niet op het label gedrukt.
3. **"Handtekening voor ontvangst" hoort bij productcode 3087 zelf**, niet
   bij de 004/020-optie — die optie verandert niets zichtbaars op het label,
   met of zonder 3087.
4. **`confirm=true` werkt probleemloos in de sandbox** zonder facturatie
   (zelfde HTTP 200, zelfde labelinhoud, nieuwe barcode) — dus "definitieve
   aanmelding" is in de sandbox veilig te testen.
5. **De postbus-validatie uit PostNL's changelog van 27 januari 2026**
   ("Receiver address cannot be a postal box" voor ontvangstcode-zendingen)
   kon **niet** gereproduceerd worden. Zowel met als zonder ontvangstcode
   gaf een fictief postbusadres dezelfde generieke waarschuwing
   (`1280103 "Address is unknown"`), nooit de specifieke afwijzing. Mogelijk
   nog niet actief in de sandbox, of onze fictieve postcode wordt niet als
   echte postbus herkend door PostNL's adresdatabase.
6. **E-mailadres via `Contacts[{ContactType:"01", Email:...}]`** werd in elke
   test geaccepteerd zonder waarschuwing.

**Conclusie:** de combinatie `ProductCodeDelivery 3087` of
`ProductOptions 004/020` + verplichte `Amounts` is de best onderbouwde optie
die momenteel bekend is, geverifieerd tegen zowel PostNL's eigen
Magento-broncode als eigen sandboxgedrag — maar **niet** bevestigd door
PostNL zelf. Daarom blijven `product_code_insured`,
`product_option_characteristic` en `product_option_option` in
`postnl_settings` volledig configureerbaar (standaard `3087`/`004`/`020`),
en blijft de status na een geslaagde aanvraag altijd `requested`, nooit
`confirmed`, totdat een mens dat apart bij PostNL heeft geverifieerd.

## Onafhankelijke verificatie via de Shipping Status API

Naast de Labelling API (die het label genereert) roept dit systeem na iedere
aanmelding automatisch ook PostNL's **Shipping Status API**
(`GET /shipment/v2/status/barcode/{barcode}`, een los, tweede PostNL-systeem)
aan — zie `lib/postnl/verification.ts`. Dit controleert, onafhankelijk van
onze eigen aanvraag:

- of de barcode daadwerkelijk bij PostNL bekend is (`confirm=false`-previews
  horen hier terecht "niet gevonden" te zijn — dat is geen fout);
- of `Amount.VerzekerdBedrag` overeenkomt met het automatisch berekende
  verzekerde bedrag;
- of `ProductOptions.CharacteristicCode`/`OptionCode` overeenkomt met
  `004`/`020`;
- of de geregistreerde productcode overeenkomt.

Live getest: een `confirm=true`-sandboxzending (productcode 3087, €1250
verzekerd) kwam terug met `ProductDescription: "Verhoogde Aansprakelijkheid
Zending"`, `Amount.VerzekerdBedrag: "EUR1250.00"` en
`ProductOptions: {CharacteristicCode:"4", OptionCode:"20"}` — onafhankelijke
bevestiging dat PostNL's eigen systeem deze waarden heeft opgeslagen, niet
alleen onze eigen aanvraag.

**Drie aparte stadia** worden in het controlescherm getoond:
1. **Aangevraagd** — wij hebben het bij PostNL ingediend.
2. **Geregistreerd bij PostNL** — de Shipping Status API bevestigt
   onafhankelijk dat barcode, verzekerd bedrag en ontvangstcode-optie
   overeenkomen (`registration_status = 'verified'`).
3. **Daadwerkelijk afgeleverd met ontvangstcode** — kan dit systeem niet
   vaststellen; vereist een echte afgeleverde zending en bevestiging door
   PostNL zelf.

**Blokkade:** ontbreekt het verzekerde bedrag of de ontvangstcode-optie bij
PostNL (`registration_status = 'mismatch'` of `'not_found'` voor een
bevestigde zending), dan wordt `verification_blocked = true` gezet en geeft
de API het labelpad niet meer vrij — de knoppen "Verzendlabel bekijken /
downloaden / printen" verdwijnen, met een duidelijke waarschuwing in de
plaats. Een "Status controleren"-knop laat de registratie op elk moment
opnieuw ophalen zonder opnieuw bij PostNL aan te melden.

## Status: Aangevraagd → Bevestigd

Naast de automatische Shipping Status-verificatie hierboven kan "Bevestigd"
(in de zin van een menselijke, buiten-dit-systeem-om geverifieerde
bevestiging) nog via:

1. **PostNL technische servicedesk** — stuur ze een barcode plus de
   geschoonde request/response uit het scherm "Technische testdetails
   bekijken" (e-mail/telefoon/straat van de ontvanger zijn daar al
   verwijderd) en vraag expliciete bevestiging.
2. **Mijn PostNL Zakelijk** — alleen zinvol voor een `confirm=true`-zending
   (een `confirm=false`-labelvoorbeeld wordt niet bij PostNL geregistreerd).
3. **Track & Trace** — alleen voor een echte (production, confirm=true)
   zending.

## Sandbox/productie wisselen vanuit Shopify

Via "Meer acties → Verzenden met PostNL" kan Twan zelf wisselen tussen
sandbox en productie (`app/api/shopify/postnl/mode/route.ts`, een
geauthenticeerde route — geen API-key zichtbaar of instelbaar vanuit
Shopify). Dit is een instelling voor de hele winkel (in `postnl_settings`),
niet per bestelling. Naar productie wisselen vereist zowel
`POSTNL_API_KEY` als `POSTNL_PRODUCTION_RIGHTS_CONFIRMED=true`; zonder een
van beide weigert de route de wissel. Een extra bevestigingsstap in de
pop-up voorkomt een onbedoelde klik. Zodra productie actief is, toont het
scherm een duidelijke waarschuwingsbanner en verandert de aanmeldknop in
"Aanmelden bij PostNL (PRODUCTIE — echte zending)". De bestaande
veiligheidslogica (blokkade bij ontbrekende verzekering/ontvangstcode,
onafhankelijke Shipping Status-verificatie, handmatige fulfilment als
standaard) verandert niet — alleen `confirm=true` i.p.v. `confirm=false`
en de productie-host/-sleutel worden dan gebruikt.

`POSTNL_PRODUCTION_RIGHTS_CONFIRMED=true` staat sinds 11-12-2026 aan, na
expliciete instructie van Twan zelf — dit is een bewuste bedrijfsbeslissing
van de accounthouder, niet een bevestiging door PostNL van de
ontvangstcode/verzekering-combinatie zelf (die blijft "Aangevraagd" totdat
de Shipping Status API of PostNL support dat apart bevestigt).

## Openstaande PostNL-rechten / bevestigingen

- [ ] Bevestiging van PostNL dat `ProductOptions 004/020` daadwerkelijk de
      ontvangstcode activeert (niet alleen dat het een geldig, gevalideerd
      veld is).
- [ ] Bevestiging of `ProductCodeDelivery 3087` het juiste/enige correcte
      productcode is voor "verzekerd + ontvangstcode", of dat een ander
      productcode (bv. 3094) passender is.
- [ ] `location code 100548` — nooit bevestigd met een screenshot van Twans
      PostNL-instellingen; aangenomen als correct.
- [ ] Of de postbus-validatie uit de changelog van 27-01-2026 al actief is.
- [ ] `POSTNL_PRODUCTION_RIGHTS_CONFIRMED` blijft bewust **niet** gezet
      totdat bovenstaande is bevestigd — zet deze pas na expliciete
      PostNL-bevestiging, nooit "om te testen".

## Database

- `postnl_settings` — 1 rij, alle configuratie (zie `app/admin/postnl`).
- `postnl_shipments` — 1 rij per `(shop_domain, order_id)`, echte en
  sandbox-shipments via de hoofd-actie (test_mode-kolom onderscheidt ze).
- `postnl_sandbox_tests` — meerdere rijen per bestelling, uitsluitend voor
  de "gesimuleerde productwaarde"-testflow; nooit gelezen door de
  productie-/orderflow.

## Belangrijkste bestanden

| Laag | Bestand |
|---|---|
| Verzekeringsstaffel | `lib/postnl/insurance.ts` |
| PostNL API-client | `lib/postnl/client.ts` |
| Zending (idempotent, status-gated) | `lib/postnl/shipment.ts` |
| Sandboxtest (gesimuleerde waarde) | `lib/postnl/sandboxTest.ts` |
| Instellingen | `lib/postnl/settingsService.ts`, `app/admin/postnl/` |
| Label-PDF → PNG | `lib/postnl/labelPreview.ts` (vereist `pdftoppm`, zie Dockerfile) |
| Signed links | `lib/postnl/labelLink.ts` |
| API-routes | `app/api/shopify/postnl/*`, `app/api/postnl/settings` |
| Shopify-extensie | `extensions/iselect-order-postnl-action/` |
| DB-migratie | `scripts/setup-postnl.sql` |

## Automatisch aanmelden bij betaling

`POSTNL_AUTO_LABELS_ENABLED=true` schakelt de wachtrij in. Stel
`POSTNL_AUTO_SHIPPING_RATES` in op de exacte Shopify-tariefnamen, gescheiden
door `|`. Voor iSelectStore is het gecontroleerde tarief `Aangetekend`.
`CRON_SECRET` beschermt de worker. Een betaalmelding plaatst uitsluitend
nieuwe orders in de wachtrij. De worker haalt de actuele order bij Shopify op.

De automatische route accepteert één verzendbaar artikel in één pakket,
een Nederlands adres, euro's en een ondubbelzinnige productwaarde na korting.
Onzekere orders verschijnen in Shopify met een reden voor handmatige controle.
De gekozen sandbox- of productieomgeving blijft aan de wachtrijtaak verbonden.
Productierechten blijven vereist wanneer verzekering of ontvangstcode nodig is.
De route registreert de zending en bewaart de barcode zonder Shopify-fulfillment
aan te maken. Een onzekere uitkomst bij PostNL leidt nooit automatisch tot een
tweede aanmelding. Gebruik de officiële app niet als tweede labelbron voor
dezelfde bestelling.
