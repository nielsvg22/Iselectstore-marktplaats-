import { ProductTemplate } from "../templates/types";

/**
 * Zet Shopify's eigen product-body_html (vrije-tekst HTML die Twan zelf
 * per product invult, bijv. een <ul><li>-lijst onder "Gedetailleerde
 * productbeschrijving") om naar leesbare platte tekst voor GoedGeplaatst.
 * Was voorheen een blinde tag-strip die <li>-items herleidde tot kale
 * regels zonder bullet — nu blijven lijst-items "• "-bullets en blijft
 * <strong>/<b> vet (GoedGeplaatst ondersteunt <b>, zie standardMarktplaatsFooter
 * hierboven), precies zoals Twan het zelf in Shopify opmaakt.
 */
export function shopifyBodyHtmlToText(html: string): string {
  return html
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/(p|div|ul|ol)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(strong|b)[^>]*>/gi, "<b>")
    .replace(/<\/(strong|b)>/gi, "</b>")
    .replace(/<(?!\/?b>)[^>]+>/gi, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function removeInternalCorrectionNotices(text: string): string {
  return text.replace(/^[ \t]*(?:•[ \t]*)?(?:<b>)?LET OP[ \t]*[—–-][ \t]*controleer:[^\r\n]*(?:\r?\n|$)/gim, "").trim();
}

export function readDescriptionNumbers(html: string | null): Record<string, string> {
  const values: Record<string, string> = {};
  const description = removeInternalCorrectionNotices(shopifyBodyHtmlToText(html ?? ""));
  for (const formatted of description.split("\n")) {
    const line = formatted.replace(/<\/?b>/gi, "").replace(/&nbsp;/gi, " ").replace(/^•\s*/, "");
    if (/(?:^batterij\s*:|batterij(?:conditie|capaciteit)|opgeladen|laadcycli)/i.test(line)) {
      const percent = line.match(/\b(100|[1-9]?\d)\s*%/)?.[1];
      const cycles = line.match(/\b(\d+)\s*(?:x|×|keer)\s*opgeladen|\b(\d+)\s+laadcycli\b/i);
      if (percent) values.battery_percentage ??= percent;
      if (cycles) values.cycle_count ??= cycles[1] ?? cycles[2];
    }
    const warranty = line.match(/\b(\d+)\s*(?:maanden?|mnd)\s+garantie\b|^garantie(?: en inclusief)?\s*:\s*(\d+)\s*(?:maanden?|mnd)\b/i);
    if (warranty) values.warranty_months ??= warranty[1] ?? warranty[2];
  }
  return values;
}

export function generateMarktplaatsDescription(
  _template: ProductTemplate,
  data: Record<string, string>,
  _shopifyTitle: string,
  shopifyBodyHtml: string | null,
  customDescription?: string
): string {
  const plain = removeInternalCorrectionNotices(shopifyBodyHtmlToText(shopifyBodyHtml ?? ""));
  const manual = removeInternalCorrectionNotices(customDescription ?? "");
  if (!plain && manual) return manual;

  // Expliciete wens (2026-12-08): "Vaste prijs! Lager bieden heeft geen zin."
  // moet de allereerste zin van de hele advertentie zijn — niet pas onderaan
  // in standardMarktplaatsFooter() zoals voorheen (die regel staat daarom
  // niet meer dubbel in de footer).
  //
  // De titel stond hier voorheen ook nog eens letterlijk herhaald
  // (shopifyTitle) — verwijderd per expliciete wens (2026-12-13): die kopie
  // wordt alleen bij het aanmaken van de advertentie geschreven en nooit
  // meer bijgewerkt als de Shopify-titel later verandert (alleen het losse
  // titelveld van de advertentie wordt gesynct, niet de omschrijving), dus
  // raakte hij stelselmatig verouderd — bevestigd live toen een "(kopie)"-
  // titel zo permanent in de omschrijving bleef staan na een titelcorrectie.
  const sections: string[] = ["<b>Vaste prijs!</b> Lager bieden heeft geen zin.", ""];

  const cosmetic = removeInternalCorrectionNotices(data.cosmetic_notes ?? "");
  if (cosmetic && !/(?:cosmetische staat|kras|deuk|gebruiksspor|gebruikte staat|licht gebruikt)/i.test(plain)) {
    sections.push("<b>Uiterlijke staat:</b>", cosmetic.trim(), "");
  }

  const accessories = data.accessories;
  if (accessories?.trim() && !/(?:inclusief|incl\.|oplaadkabel|adapter|\bdoos\b)/i.test(plain)) {
    sections.push("Inclusief:", accessories.trim(), "");
  }

  if (plain) sections.push(plain, "");

  sections.push("Alle foto's zijn van het daadwerkelijke apparaat.", "");
  sections.push(standardMarktplaatsFooter());

  return sections.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Vaste tekst die Twan per expliciete instructie (2026-12-02) standaard
 * onderaan ELKE Marktplaats-advertentie wil — nooit op de Shopify
 * productpagina zelf. Letterlijke tekst voor elk producttype gelijk.
 *
 * Had tot 2026-12-08 een eigen "Over dit product: Gedetailleerde
 * productbeschrijving"-blok met vier bullets (origineel/onderdelen,
 * batterijcapaciteit, cosmetische staat, garantie/doos) — dat was Twans
 * eigen voorbeeldtekst, letterlijk blijven staan i.p.v. per product
 * ingevuld, en dupliceerde zo altijd met verkeerde waarden de echte
 * Specificaties/Uiterlijke staat hierboven én Twans eigen Shopify-
 * productbeschrijving (shopifyBodyHtml). Verwijderd, niet vervangen.
 *
 * Vetgedrukt als `<b>tekst</b>` (HTML), niet Markdown `**tekst**` — een
 * live testpost (2026-12-02, ad 9951972) bevestigde dat GoedGeplaatst de
 * `**`-tekens stilletjes weghaalt; de omschrijvingseditor zelf heeft een
 * echte B/I/U/Lijst-toolbar, dus HTML is de daadwerkelijk ondersteunde
 * opmaak. Dezelfde test liet ook zien dat een emoji (🔎) corrupt aankomt
 * (letterlijk "🔎" in de omschrijving) — daarom geen emoji hier.
 */
function standardMarktplaatsFooter(): string {
  return [
    "<b>Productspecificaties</b>",
    "Zie voor uitgebreide specificaties de Apple-website onder iPhone, iPad of Apple Watch vergelijken of neem contact met ons op.",
    "",
    "<b>Eerst bekijken alvorens te kopen?</b>",
    "<b>Bekijk</b> het product op afspraak <b>in Apeldoorn</b> of <b>bestel</b> eenvoudig <b>via</b> onze <b>webshop</b> (betaling via creditcard ook mogelijk). Wij garanderen betrouwbare en kwalitatief hoogwaardige Apple-producten.",
    "",
    "<b>0% BTW</b>",
    "Bij aankoop is een margefactuur mogelijk (let op: BTW niet aftrekbaar voor ondernemers).",
    "",
    "<b>Levertijd</b>",
    "1-2 werkdagen (meestal voor 18:30 besteld is morgen in huis) mits PostNL de afspraken nakomt.",
    "",
    "<b>Prijs</b>",
    "Let op: <b>vaste</b> en zeer scherpe <b>prijs</b>. Nieuwe/refurbished toestellen bij andere refurbished bedrijven zijn duurder, bevatten vaak geen originele vervangen onderdelen en hebben mogelijk een slechtere batterijconditie, wat resulteert in mindere kwaliteit en onbetrouwbaarheid. Ook ziet u niet het exacte toestel dat u koopt.",
    "Bij iSelectStore krijgt u altijd originele Apple-producten van de hoogste kwaliteit met veelal hogere batterijcondities.",
    "",
    "Waarom kiezen voor iSelectStore?",
    "",
    "• <b>Gedetailleerde productfoto's</b> Bekijk precies wat je koopt, inclusief eventuele gebruikssporen.",
    "• <b>Alleen originele onderdelen</b> Is er een onderdeel vervangen dan laten we zien welk onderdeel dit is en garanderen we dat het altijd vervangen is voor een origineel Apple onderdeel.",
    "• <b>Beste prijs, altijd kwaliteit</b> Vergelijk gerust: je krijgt bij ons kwaliteit voor een scherpe prijs.",
    "• <b>Exacte batterijconditie</b> Bekijk per toestel de batterijconditie en het aantal laadcycli.",
    "• <b>6–12 maanden garantie</b> Met persoonlijke service, vaak ook buiten kantoortijden.",
    "• <b>Inruil mogelijk</b> Ruil je oude toestel eenvoudig in.",
    "• <b>5-sterren gewaardeerd</b> op basis van meer dan 1000 reviews (zie Google, Marktplaats en webwinkelkeur)",
    "• <b>5 jaar ervaring</b> op het gebied van tweedehands Apple producten",
    "",
    "Heeft u vragen?",
    "",
    "Wij geven graag koopadvies",
    "Bel +31643295022 of WhatsApp ons via de website.",
    "",
    "Betaling",
    "",
    "Dit product kan bij afhalen betaald worden via een iDEAL/WERO betaalverzoek (Tikkie), bankoverschrijving of contant (we raden u aan bij afhalen vooraf uw betaallimiet te verhogen)",
    "",
    "Product updates (blijf op de hoogte)",
    "",
    "Op zoek naar een specifiek model of uitvoering? Meld u dan aan onderaan onze webshop bij (blijf op de hoogte) en krijg updates wanneer het model online komt wat jij zoekt!",
    "",
    "Voorraad en onderscheidend vermogen",
    "",
    "Bekijk onze webshop voor de huidige voorraad en ontdek wat iSelectStore uniek maakt",
    "",
    "Met vriendelijke groet,",
    "",
    "Twan de Haas",
    "iSelectStore (voorheen BestBuyPhone)",
    "Apeldoorn",
    "+31643295022",
    "info@iselectstore.nl",
    "KVK: 84268891",
  ].join("\n");
}
