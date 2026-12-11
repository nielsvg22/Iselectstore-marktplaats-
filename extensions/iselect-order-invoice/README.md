# iSelectStore-factuur in Shopify Admin

De orderpagina in Shopify toont het factuurnummer en de mailstatus. **Print factuur** opent de opgeslagen pdf in een nieuw tabblad. **Opnieuw verzenden** zet dezelfde pdf opnieuw klaar voor het testadres. Dezelfde pdf gaat als bijlage in een aparte mail. De Shopify-bestelbevestiging wordt onafhankelijk verzonden.

## Proefomgeving

Factuurmails gaan uitsluitend naar `nielsfifa448@gmail.com` bij een bestelling op dat adres. Andere bestellingen worden in deze proefversie overgeslagen.

- De server voert `scripts/setup-invoices.sql` uit zodra de factuurproef is ingeschakeld. De printknop gebruikt de reeds bestaande tabel `print_jobs` en een aangesloten Windows-printagent.
- Registreer de `orders/paid`-webhook en publiceer de Admin UI-extensie via de bestaande Shopify-app. Voeg het blok toe op een Shopify-bestelpagina.
- Stel de bestaande Shopify-appcredentials en `SHOPIFY_STORE_DOMAIN` in. Stel daarnaast `CRON_SECRET` en de bestaande SMTP- of Resend-provider in. Gebruik een geverifieerde afzender voor de proefomgeving.
- Vul `INVOICE_SELLER_NAME`, `INVOICE_SELLER_ADDRESS`, `INVOICE_SELLER_POSTAL_CITY`, `INVOICE_SELLER_COUNTRY`, `INVOICE_SELLER_VAT_ID` en `INVOICE_SELLER_KVK` in met de officiële factuurgegevens.
- Zet `INVOICE_MODE=margin-only` uitsluitend aan voor het testen van een winkel waarvan de betrokken verkoop onder de margeregeling valt. Deze eerste versie verwerkt betaalde EUR-orders met €0 door Shopify geregistreerde belasting en volledige factuurgegevens. Cadeaubonartikelen worden overgeslagen.
- Controleer met een voordien niet verwerkte testbestelling de bijlage, printopdracht, kortingen en verzending en of een herhaalde webhook hetzelfde document gebruikt. Controleer ook de definitieve factuurnummerreeks en de verwerking van creditfacturen voordat de automatisering op echte klantbestellingen wordt aangezet. De huidige proefreeks is `TEST-IS-<Shopify-ordernummer>`.

De server verstuurt de wachtrij periodiek. SMTP gebruikt één poging en vraagt bij een onzekere uitkomst om controle. Resend kan met dezelfde idempotentiesleutel opnieuw proberen tot 20 uur na de eerste poging. Terugbetalingen, automatisch creditfacturen maken en gecombineerd printen met een PostNL-label zijn nog niet geïmplementeerd.
