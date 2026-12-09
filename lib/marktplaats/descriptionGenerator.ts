import { ProductTemplate } from "../templates/types";
import { FIELD_LIBRARY } from "../templates/types";

/**
 * Zet Shopify's eigen product-body_html (vrije-tekst HTML die Twan zelf
 * per product invult, bijv. een <ul><li>-lijst onder "Gedetailleerde
 * productbeschrijving") om naar leesbare platte tekst voor GoedGeplaatst.
 * Was voorheen een blinde tag-strip die <li>-items herleidde tot kale
 * regels zonder bullet — nu blijven lijst-items "• "-bullets en blijft
 * <strong>/<b> vet (GoedGeplaatst ondersteunt <b>, zie standardMarktplaatsFooter
 * hierboven), precies zoals Twan het zelf in Shopify opmaakt.
 */
function shopifyBodyHtmlToText(html: string): string {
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

function formatLine(key: string, value: string): string | null {
  const field = FIELD_LIBRARY[key];
  const label = field?.label ?? key;
  if (field?.kind === "boolean") {
    return value === "true" ? `${label}: ja` : null; // skip when false/empty
  }
  if (key === "cosmetic_highlight") return value.trim();
  if (key === "battery_percentage") return `Batterijconditie: ${value}%`;
  if (key === "warranty_months") return `Garantie: ${value} maanden`;
  if (key === "cycle_count") return `Cycli: ${value}`;
  return `${label}: ${value}`;
}

/**
 * Marktplaats description generator. Never a blind copy of the Shopify
 * description — built from structured fields, skipping anything empty.
 */
export function generateMarktplaatsDescription(
  template: ProductTemplate,
  data: Record<string, string>,
  shopifyTitle: string,
  shopifyBodyHtml: string | null,
  customDescription?: string
): string {
  if (customDescription && customDescription.trim().length > 0) {
    return customDescription.trim();
  }

  const specLines: string[] = [];
  for (const key of template.marktplaatsDescriptionFields) {
    if (key === "cosmetic_notes" || key === "accessories") continue; // handled separately below
    if (key === "condition" && data.cosmetic_highlight?.trim()) continue;
    const value = data[key];
    if (!value || value.trim().length === 0) continue;
    const line = formatLine(key, value);
    if (line) specLines.push(`- ${line}`);
  }

  // Expliciete wens (2026-12-08): "Vaste prijs! Lager bieden heeft geen zin."
  // moet de allereerste zin van de hele advertentie zijn, vóór zelfs de
  // titelregel — niet pas onderaan in standardMarktplaatsFooter() zoals
  // voorheen (die regel staat daarom niet meer dubbel in de footer).
  const sections: string[] = ["<b>Vaste prijs!</b> Lager bieden heeft geen zin.", "", shopifyTitle, ""];

  if (specLines.length > 0) {
    sections.push("Specificaties:", ...specLines, "");
  }

  const cosmetic = data.cosmetic_notes;
  if (cosmetic && cosmetic.trim().length > 0) {
    sections.push("<b>Uiterlijke staat:</b>", cosmetic.trim(), "");
  }

  const accessories = data.accessories;
  if (accessories && accessories.trim().length > 0) {
    sections.push("Inclusief:", accessories.trim(), "");
  }

  if (shopifyBodyHtml && shopifyBodyHtml.trim().length > 0) {
    const plain = shopifyBodyHtmlToText(shopifyBodyHtml);
    if (plain.length > 0) sections.push(plain, "");
  }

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
