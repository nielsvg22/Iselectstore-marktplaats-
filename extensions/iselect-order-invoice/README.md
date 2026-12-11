# iSelectStore-factuur in Shopify Admin

De orderpagina in Shopify toont het factuurnummer en de mailstatus. **Print factuur** opent de opgeslagen pdf in een nieuw tabblad. **Opnieuw verzenden** zet dezelfde pdf opnieuw klaar voor de klant. Dezelfde pdf gaat als bijlage in een aparte mail. De Shopify-bestelbevestiging wordt onafhankelijk verzonden.

## Live factuurmail

- Een nieuw betaald Shopify-order dat aan de margecontroles voldoet, krijgt automatisch een afzonderlijke mail met de pdf. Shopify-testorders worden niet automatisch gemaild.
- De ontvanger is het e-mailadres van de bestelling. Stel in de backend `INVOICE_BCC_EMAIL` in voor een blinde controlekopie. Het voormalige testadres wordt nooit als primaire ontvanger gebruikt.
- Eerder opgebouwde concepten worden alleen verzonden met de knop **Factuur verzenden**. Reeds verzonden facturen kunnen handmatig opnieuw worden gemaild.
- Gebruik `INVOICE_MODE=margin-only` met de Shopify-credentials, `SHOPIFY_STORE_DOMAIN`, `CRON_SECRET`, de bestaande SMTP- of Resend-provider en de zes `INVOICE_SELLER_*`-velden. De backend voert `scripts/setup-invoices.sql` bij het starten uit.
- Deze route verwerkt betaalde EUR-orders met €0 in Shopify geregistreerde belasting en volledige factuurgegevens. Cadeaubonartikelen worden overgeslagen.

De server verstuurt de wachtrij periodiek. SMTP gebruikt één poging en vraagt bij een onzekere uitkomst om controle. Resend kan met dezelfde idempotentiesleutel opnieuw proberen tot 20 uur na de eerste poging. Terugbetalingen, automatisch creditfacturen maken en gecombineerd printen met een PostNL-label zijn nog niet geïmplementeerd.
