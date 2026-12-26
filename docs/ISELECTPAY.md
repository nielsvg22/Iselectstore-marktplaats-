# iSelectPay — testprototype (bankoverschrijving via QR/SEPA)

> **Status: uitsluitend een testprototype.** Werkt alleen tegen de geïsoleerde
> Shopify-ontwikkelwinkel `iselect-test.myshopify.com` en een losse Neon
> DB-branch (`iselectpay-test`). Raakt de live iSelectStore-webshop,
> productiedatabase of echte PostNL-/banksystemen op geen enkel punt aan.
> Productiegebruik vereist een aparte, expliciete goedkeuring en is in deze
> vorm NIET geschikt voor live gebruik — zie "Openstaande risico's" hieronder.

## 1. Architectuur

```
Checkout (testwinkel) → order aangemaakt (onbetaald, iSelectPay als
handmatige betaalmethode)
        │
        ├─ webhook orders/create (HMAC-geverifieerd) ──┐
        │                                                ▼
        └─ (alternatief, huidige extensie) ───► createPaymentRequest()
                                                          │
                                           iselectpay_payment_request (Neon)
                                                          │
                                          /iselectpay/[reference] (betaalscherm)
                                            ├─ SEPA/EPC-QR-code
                                            └─ "Betaalgegevens kopiëren"-knop
                                                          │
                                   elke 3s: GET /api/iselectpay/status
                                                          │
                                        checkAndProcessPayment()
                                                          │
                                   MockBankingAdapter (lib/iselectpay/banking)
                                                          │
                      paid → orderCreateManualPayment (Shopify Admin GraphQL)
                                                          │
                                   registerMockShipment() (Printstation-mock)
```

Belangrijkste modules:
- `lib/iselectpay/guard.ts` — harde productieblokkade (store-ID-allowlist + `ISELECTPAY_TEST_MODE`).
- `lib/iselectpay/shopifyClient.ts` — eigen, geïsoleerde Shopify Admin API-client (test-credentials, nooit de productie-tokenservice).
- `lib/iselectpay/db.ts` — eigen Postgres-pool (`ISELECTPAY_TEST_DATABASE_URL`), schema + transactiehelper.
- `lib/iselectpay/paymentService.ts` — kernlogica: aanmaken, pollen, idempotent/race-safe betaald markeren.
- `lib/iselectpay/banking/` — bankonafhankelijke adapter-interface + `MockBankingAdapter` (enige adapter die in dit prototype bestaat).
- `lib/iselectpay/sepaQr.ts` — EPC069-12 SEPA-QR-generator.
- `lib/iselectpay/printstationMock.ts` — gesimuleerde Printstation-koppeling (fictieve labels, raakt nooit de echte Printstation-tabellen of PostNL).
- `app/iselectpay/[reference]/` — het betaalscherm.
- `app/admin/iselectpay/` — beheerscherm (overzicht, mock-scenario kiezen, audit log, mock-refund).
- `app/api/iselectpay/*` — alle API-routes (create, status, qr, mock-label, mock-scenario, admin/*).
- `app/api/webhooks/iselectpay-orders-create/` — HMAC-geverifieerde webhook-ingang (veiliger alternatief voor client-side aanroepen).

## 2. Installatie / configuratie

Vereiste env-vars (zie `.env.local`, nooit gecommit):
```
ISELECTPAY_TEST_SHOPIFY_STORE_DOMAIN=iselect-test.myshopify.com
ISELECTPAY_TEST_SHOPIFY_CLIENT_ID=...
ISELECTPAY_TEST_SHOPIFY_CLIENT_SECRET=...
ISELECTPAY_TEST_SHOPIFY_API_VERSION=2024-10
ISELECTPAY_TEST_DATABASE_URL=...   # Neon-branch "iselectpay-test"
ISELECTPAY_TEST_SHOPIFY_WEBHOOK_SECRET=...  # alleen nodig als de orders/create-webhook geregistreerd wordt
ISELECTPAY_BANKING_MODE=mock
ISELECTPAY_TEST_MODE=true
ADMIN_PANEL_PASSWORD=...   # al bestaand in dit project, hergebruikt voor /admin/iselectpay
```

Eenmalige handmatige stap in Shopify Admin (geen API bestaat hiervoor):
**Instellingen → Betalingen → Handmatige betaalmethoden → iSelectPay (bankoverschrijving) toevoegen** op `iselect-test.myshopify.com`.

Optioneel: registreer de webhook `orders/create` naar
`/api/webhooks/iselectpay-orders-create` (bijv. via `app/api/webhooks/register`-patroon) voor de veiligere, server-to-server flow.

## 3. Teststrategie — de 8 verplichte scenario's

Alles hieronder gebeurt via **Admin → `/admin/iselectpay`** (wachtwoord =
`ADMIN_PANEL_PASSWORD`): kies per betaalverzoek een mock-scenario in de
dropdown, open daarna `/iselectpay/<referentie>` (of ververs die pagina) om
het resultaat te zien.

| # | Scenario | Verwacht resultaat |
|---|----------|---------------------|
| 1 | `success` | Status → `paid`, Shopify-order krijgt `orderCreateManualPayment`, mock-Printstation-zending aangemaakt |
| 2 | `underpaid` | Status → `underpaid`, 80% van bedrag geregistreerd, **order NIET** als betaald gemarkeerd |
| 3 | `overpaid` | Status → `overpaid`, 120% van bedrag geregistreerd, **order NIET** als betaald gemarkeerd |
| 4 | `wrong_reference` | Status → `failed`, audit log meldt kenmerk-mismatch, vereist handmatige koppeling |
| 5 | `duplicate` | Status → `duplicate`, audit log meldt dubbele betaling |
| 6 | `delayed` | Status blijft `pending` tot 20s na aanmaak, daarna automatisch `paid` bij volgende poll |
| 7 | `cancelled` | Status → `cancelled`, pollen stopt |
| 8 | `expired` | Na het verstrijken van `expires_at` (30 min, of eerder te forceren door de rij direct te testen) → status `expired` |

Daarnaast gedekt door de code zelf (niet los te "kiezen" als scenario, maar
inherent getest via de transactielogica):
- **QR-generatie**: `/api/iselectpay/qr?reference=...` — getest, geeft geldige PNG met EPC069-12-payload.
- **Mobiele betaalpagina**: `/iselectpay/[reference]` — responsive, met QR + kopieerknop.
- **Statussync/polling**: elke 3s via `/api/iselectpay/status`.
- **Dubbele webhooks**: de `orders/create`-webhook en `createPaymentRequest` zijn idempotent op `(shop_domain, order_id)` — een tweede identieke aanroep hergebruikt het bestaande betaalverzoek in plaats van een nieuwe aan te maken.
- **Race-conditions**: `markAsPaidIdempotently` gebruikt `SELECT ... FOR UPDATE` binnen een transactie — twee gelijktijdige "paid"-polls kunnen nooit allebei de Shopify-mutatie uitvoeren.
- **Simulatie Printstation**: `registerMockShipment()` + `/api/iselectpay/mock-label` — fictief label, nooit een echte PostNL-aanroep.
- **Bescherming tegen productietoegang**: `lib/iselectpay/guard.ts` — elke Shopify- en DB-aanroep controleert eerst het toegestane store-domein; geverifieerd doordat de code faalt zodra `ISELECTPAY_TEST_MODE` niet `"true"` is of het domein niet exact matcht.

### Bekende testbeperking in deze sandbox
Directe Postgres-TCP-verbindingen zijn vanuit deze ontwikkel-sandbox
geblokkeerd (niet vanuit de uiteindelijke hostingomgeving, bijv. Coolify).
Daardoor zijn: (a) `npx tsc --noEmit` en de productie-`next build` wél
succesvol uitgevoerd (beide slagen zonder fouten), (b) het databaseschema is
rechtstreeks via Neons eigen (HTTPS-based) tool aangemaakt en geverifieerd op
de `iselectpay-test`-branch, maar (c) een volledige, levende klik-door-test
van alle 8 scenario's via de draaiende Next.js-app kon in déze sandbox niet
worden uitgevoerd. Dit moet alsnog gebeuren zodra de code op een omgeving met
normale netwerktoegang (test-/staging-Coolify-app) draait, vóórdat dit als
"volledig getest" wordt beschouwd.

## 4. Beveiliging — wat is wel/niet gedaan

- ✅ Store-ID-allowlist + test-mode-vlag vóór elke Shopify-/DB-mutatie.
- ✅ Rate limiting op alle publieke API-routes (hergebruik van `lib/rateLimit.ts`).
- ✅ Idempotentie (unieke constraints + `ON CONFLICT`) en racebescherming (`FOR UPDATE`-lock).
- ✅ Admin-routes achter `ADMIN_PANEL_PASSWORD` (hergebruik bestaand patroon).
- ✅ Webhookverificatie via HMAC-SHA256 (hergebruik bestaande `verifyShopifyWebhookHmac`).
- ✅ Volledige audit-logging van elke statusovergang.
- ✅ Nooit bank-inloggegevens, PIN's of betaalkaartgegevens verwerkt — de mock-adapter kent uitsluitend een door de tester gekozen scenario-string.
- ⚠️ Betalingskenmerk is willekeurig maar niet cryptografisch lang (6 hex-tekens) — voor een productieversie zou dit langer/minder voorspelbaar moeten.
- ⚠️ Er is geen eigen rate limiting op het aantal keer dat een admin het mock-scenario kan wijzigen — niet nodig in een testomgeving, wel relevant als dit patroon ooit zou worden hergebruikt.

## 5. Openstaande risico's en vereisten voor eventueel productiegebruik

**Dit is geen volledige lijst van "nog te bouwen features" maar van punten
die VERPLICHT moeten worden opgelost/bevestigd voordat hier ooit méér dan
testverkeer doorheen mag.**

1. **Shopify-voorwaarden** — sectie 2.3.18 van Shopify's API License and
   Terms of Use beperkt "alternatieven voor Shopify Checkout voor checkout
   of betalingsverwerking" zonder expliciete schriftelijke toestemming van
   Shopify. Een *handmatige betaalmethode* zoals hier gebruikt, waarbij de
   klant gewoon door Shopify's eigen checkout loopt en alleen de
   *afhandeling na* het plaatsen van de order extern gebeurt, ligt dichter bij
   reeds getolereerde patronen (bankoverschrijving-apps, BNPL-apps) dan bij
   het ene bekende afgekeurde precedent (dat liet de klant Shopify's checkout
   vóór elke betaalstap al verlaten) — maar dit is een **inferentie, geen
   officiële Shopify-bevestiging**. Vóór productiegebruik: schriftelijk
   navragen bij Shopify, of op zijn minst bevestigen dat dit patroon
   overeenkomt met een reeds expliciet toegestane categorie.
2. **Echte bank-adapter ontbreekt volledig** — dit prototype bevat
   uitsluitend `MockBankingAdapter`. Een productieversie heeft een echte
   koppeling nodig (bijv. een PSD2/Open Banking-koppeling of handmatige
   afschrift-matching) — dat is een apart, nog niet gestart traject.
3. **Beneficiary-IBAN is fictief** (`NL00TEST0123456789`, geen geldig
   IBAN-controlegetal) — bewust, om te voorkomen dat iemand dit per ongeluk
   voor een echte overschrijving gebruikt. Moet worden vervangen door een
   echte, geverifieerde zakelijke IBAN zodra dit ooit productie ingaat.
   .
4. **Checkout-extensiepunt nog niet gebouwd** — dit prototype roept
   `createPaymentRequest` aan via een losse webhook/testroute; een
   Thank You/Order Status-pagina-extensie die de klant automatisch naar
   `/iselectpay/[reference]` doorstuurt, is nog niet gebouwd (wel
   architectuur-matig voorzien, zie boven) — vereist onderzoek naar welke
   Checkout UI Extension-doelen beschikbaar zijn voor het actuele
   Shopify-abonnement/distributietype.
5. **Geen juridische/AVG-toets** uitgevoerd op het verwerken van
   klantgegevens (e-mailadres, bestelgegevens) in de losse `iselectpay_*`
   -tabellen — vóór productiegebruik hoort hier een privacy-/verwerkersanalyse
   bij, net als bij de rest van de applicatie.
6. **Geen externe penetratietest/security-review** uitgevoerd op deze
   module — alleen eigen code-review en de hierboven genoemde maatregelen.
7. **Live doorklik-test nog niet uitgevoerd** (zie sectiebeperking
   hierboven) — moet alsnog gebeuren op een omgeving met echte Postgres-
   netwerktoegang voordat dit als "werkend prototype" buiten deze repo wordt
   gepresenteerd.
