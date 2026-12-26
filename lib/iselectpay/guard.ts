/**
 * iSelectPay TEST-omgeving — harde productieblokkade.
 *
 * Dit project mag UITSLUITEND tegen de Shopify Development Store
 * iselect-test.myshopify.com draaien (zie de opdracht: "Controleer vóór
 * iedere Shopify-mutatie of het store-ID overeenkomt met het expliciet
 * toegestane development-store-ID" en "Implementeer een technische
 * blokkade waardoor requests naar de productieomgeving automatisch
 * worden geweigerd").
 *
 * Verdedigingslagen (bewust meervoudig, niet één enkele check):
 *   1. Een apart env-variabelenprefix (ISELECTPAY_TEST_*) dat nergens
 *      overlapt met de bestaande productievariabelen (SHOPIFY_STORE_DOMAIN,
 *      DATABASE_URL, ...) — zie lib/iselectpay/shopifyClient.ts en db.ts.
 *   2. assertAllowedStoreDomain(): wordt aangeroepen vóór ELKE Shopify-
 *      mutatie in dit domein en vergelijkt het daadwerkelijke
 *      store-domein (zoals Shopify dat zelf teruggeeft, nooit alleen de
 *      geconfigureerde env-waarde) met de hardcoded allowlist hieronder.
 *   3. ISELECTPAY_TEST_MODE moet letterlijk "true" zijn, anders wordt
 *      alles geweigerd — geen enkele andere waarde (ontbrekend, "false",
 *      een typo) wordt als "toegestaan" geïnterpreteerd.
 *
 * Nooit aanpassen om een ander domein toe te voegen zonder expliciete,
 * schriftelijke instructie van de opdrachtgever — zie de harde eis in de
 * opdracht ("Als geen development store beschikbaar is... stop dan iedere
 * externe wijziging").
 */

const ALLOWED_STORE_DOMAINS = ["iselect-test.myshopify.com"] as const;

export class IselectPayProductionGuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IselectPayProductionGuardError";
  }
}

/** Throws unless ISELECTPAY_TEST_MODE is exactly "true". Call this first, before anything else. */
export function assertTestModeEnabled(): void {
  if (process.env.ISELECTPAY_TEST_MODE !== "true") {
    throw new IselectPayProductionGuardError(
      "iSelectPay-blokkade: ISELECTPAY_TEST_MODE staat niet (of niet exact) op 'true'. " +
        "Dit project mag alleen draaien met deze flag expliciet aan. Geen enkele Shopify-aanroep wordt uitgevoerd."
    );
  }
}

/**
 * Throws unless the given domain is on the hardcoded allowlist. Call this
 * with the domain as CONFIGURED (before any network call) and again with
 * the domain Shopify's own API response reports back (defense in depth —
 * a misconfigured env var alone should never be enough to reach production).
 */
export function assertAllowedStoreDomain(domain: string | null | undefined): asserts domain is string {
  assertTestModeEnabled();
  const normalized = (domain ?? "").trim().toLowerCase();
  if (!normalized || !(ALLOWED_STORE_DOMAINS as readonly string[]).includes(normalized)) {
    throw new IselectPayProductionGuardError(
      `iSelectPay-blokkade: store-domein "${domain}" staat niet op de toegestane lijst ` +
        `(${ALLOWED_STORE_DOMAINS.join(", ")}). Mutatie geweigerd.`
    );
  }
}

/** Convenience export for anything that just wants to confirm the single allowed domain. */
export const ISELECTPAY_ALLOWED_STORE_DOMAIN = ALLOWED_STORE_DOMAINS[0];
