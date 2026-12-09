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

const batteryPattern = /\b(100|[1-9]?\d)\s*%\s*(?:batt(?:erij(?:conditie|capaciteit)?)?\b)?/i;
const warrantyDurationPattern = /\b(\d+)\s+maanden?\s+garantie\b|\bgarantie\s*:\s*(\d+)\s+maanden?\b/i;
const cyclesPattern = /\b(\d+)\s*(?:x\s*opgeladen|keer\s*opgeladen|laadcycli|cycli)\b/i;

function descriptionLines(html: string | null): string[] {
  return shopifyBodyHtmlToText(html ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
}

function plainLine(line: string): string {
  return line.replace(/<\/?b>/gi, "").replace(/^•\s*/, "");
}

export function readDescriptionBattery(html: string | null): Record<string, string> {
  const values: Record<string, string> = {};
  for (const formattedLine of descriptionLines(html)) {
    const line = plainLine(formattedLine);
    if (/\bbatt|opgeladen|cycli/i.test(line)) {
      const percentage = line.match(batteryPattern)?.[1];
      const cycles = line.match(cyclesPattern)?.[1] ?? line.match(/(?:laad)?cycli\s*:\s*(\d+)/i)?.[1];
      if (percentage) values.battery_percentage ??= percentage;
      if (cycles) values.cycle_count ??= cycles;
    }
  }
  return values;
}

/** Preserve the merchant's wording and fill the four device details once. */
export function generateMarktplaatsDescription(
  data: Record<string, string>,
  shopifyBodyHtml: string | null,
  customDescription?: string
): string {
  if (customDescription?.trim()) return customDescription.trim();

  const authored = descriptionLines(shopifyBodyHtml).filter((line) =>
    !/^(?:🔎\s*)?Gedetailleerde productbeschrijving\s*:?$/i.test(plainLine(line))
  );
  const first = authored[0];
  const introduction = first && !/^(?:batterij|conditie|garantie|inclusief|incl\.|uiterlijke staat|cosmetische staat)|^\d+\s*%/i.test(plainLine(first))
    ? authored.shift()
    : undefined;
  const battery = { ...data, ...readDescriptionBattery(shopifyBodyHtml) };
  const cosmeticPattern = /cosmetisch|uiterlijke staat|kras|deuk|gebruiksspor|gebruikte staat|licht gebruikt|zeer nette staat/i;
  const warrantyPattern = /\bgarantie\b|^(?:inclusief\b|incl\.)/i;
  const isBatteryLine = (line: string) => /\bbatterij(?:conditie|capaciteit)\b|\d+\s*(?:x|keer)\s*opgeladen|\b(?:laad)?cycli\b/i.test(line);
  const cosmeticLine = authored.find((line) => cosmeticPattern.test(plainLine(line)));
  const warrantyLines = authored.filter((line) => warrantyPattern.test(plainLine(line)));
  const otherLines = authored.filter((line) => line !== cosmeticLine && !warrantyLines.includes(line) &&
    (!isBatteryLine(plainLine(line)) || !(battery.battery_percentage || battery.cycle_count)));

  const details: string[] = [];
  if (introduction) details.push(introduction);
  const batteryDetails = [
    battery.battery_percentage ? `${battery.battery_percentage}% batterijconditie` : "",
    battery.cycle_count ? `${battery.cycle_count} keer opgeladen` : "",
  ].filter(Boolean);
  if (batteryDetails.length) details.push(`• ${batteryDetails.join(" — ")}`);

  const highlight = data.cosmetic_highlight?.trim();
  const notes = cosmeticLine ? plainLine(cosmeticLine) : data.cosmetic_notes?.trim();
  const cosmetic = notes && (!highlight || notes.toLowerCase().includes(highlight.toLowerCase()))
    ? notes
    : [highlight, notes].filter(Boolean).join(" — ");
  if (cosmetic) details.push(`• ${cosmetic}`);

  const authoredWarranty = warrantyLines.map(plainLine);
  const warranty = data.warranty_months ? `${data.warranty_months} maanden garantie` : "";
  const authoredMonths = authoredWarranty.join(" ").match(warrantyDurationPattern);
  const months = authoredMonths?.[1] ?? authoredMonths?.[2];
  const coverage = months ? `${months} maanden garantie` : warranty;
  const authoredExtras = authoredWarranty.map((line) => line
    .replace(warrantyDurationPattern, "")
    .replace(/^(?:inclusief\b|incl\.)\s*/i, "")
    .replace(/^[\s,;+–—-]+|[.\s]+$/g, "")
  ).filter(Boolean).join(", ");
  const extras = authoredExtras || data.accessories?.trim().replace(/[.]$/, "") || (data.box_included === "true" ? "doos" : "");
  if (coverage || extras) details.push(`• Inclusief ${[coverage, extras].filter(Boolean).join(", ")}`);
  details.push(...otherLines);

  return [
    "<b>Vaste prijs!</b> Lager bieden heeft geen zin.",
    details.join("\n"),
    "Alle foto's zijn van het daadwerkelijke apparaat.",
    standardMarktplaatsFooter(),
  ].filter(Boolean).join("\n\n");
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
