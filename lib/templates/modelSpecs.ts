// Fabrieksspecificaties per Apple-model, gebruikt om de "Algemene
// specificaties"-sectie op de productpagina automatisch aan te vullen zodra
// een admin een model/serie kiest (zie extensions/.../handleValueChange).
// Alle waarden zijn met de hand geverifieerd tegen Apple's eigen
// support.apple.com tech-specs pagina's (nooit verzonnen of geschat) —
// zie de `source_url` per model voor de exacte bron.
//
// Dit bestand bepaalt ALLEEN de "Algemene specificaties"-kenmerken
// (shopifyFeatureFields in registry.ts) — het raakt nooit de velden die al
// naar Marktplaats/GoedGeplaatst gesynchroniseerd worden (titels, attributen).
//
// Sleutels moeten exact overeenkomen met de dropdown-waarden in registry.ts
// (IPHONE_MODEL_OPTIONS, IPAD_MODEL_OPTIONS, WATCH_SERIES_OPTIONS, en voor
// Mac een los samengestelde sleutel — zie lookupMacSpecs hieronder).

export interface ModelSpec {
  screen_size?: string;
  screen_type?: string;
  screen_resolution?: string;
  chip?: string;
  battery_info?: string;
  weight_grams?: number;
  dimensions_mm?: string;
  connector_type?: string;
  water_resistance?: string;
  ram_options?: string;
  source_url?: string;
}

// ---------------------------------------------------------------------------
// iPhone — sleutel = exacte IPHONE_MODEL_OPTIONS-waarde uit registry.ts.
// Let op: "iPhone 17 Air" is Apple's marketingnaam "iPhone Air" (geen "17"
// in de echte naam) — de sleutel hier is bewust gelijk gehouden aan de
// GoedGeplaatst-enumwaarde die in de dropdown staat, de specs zelf zijn die
// van het echte "iPhone Air"-toestel (support.apple.com/en-us/125092).
// ---------------------------------------------------------------------------
export const IPHONE_SPECS: Record<string, ModelSpec> = {
  "iPhone 14": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2532 x 1170-pixel resolution",
    chip: "A15 Bionic", battery_info: "Video playback: up to 20 hours", weight_grams: 172,
    dimensions_mm: "146.7 x 71.5 x 7.80 mm", connector_type: "Lightning", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111850",
  },
  "iPhone 14 Plus": {
    screen_size: "6.7-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2778 x 1284-pixel resolution",
    chip: "A15 Bionic", battery_info: "Video playback: up to 26 hours", weight_grams: 203,
    dimensions_mm: "160.8 x 78.1 x 7.80 mm", connector_type: "Lightning", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111854",
  },
  "iPhone 14 Pro": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2556 x 1179-pixel resolution",
    chip: "A16 Bionic", battery_info: "Video playback: up to 23 hours (up to 20 hours streamed)", weight_grams: 206,
    dimensions_mm: "147.5 x 71.5 x 7.85 mm", connector_type: "Lightning", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111849",
  },
  "iPhone 14 Pro Max": {
    screen_size: "6.7-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2796 x 1290-pixel resolution",
    chip: "A16 Bionic", battery_info: "Video playback: up to 29 hours (up to 25 hours streamed)", weight_grams: 240,
    dimensions_mm: "160.7 x 77.6 x 7.85 mm", connector_type: "Lightning", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111846",
  },
  "iPhone 15": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2556 x 1179-pixel resolution",
    chip: "A16 Bionic", battery_info: "Video playback: up to 20 hours", weight_grams: 171,
    dimensions_mm: "147.6 x 71.6 x 7.80 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111831",
  },
  "iPhone 15 Plus": {
    screen_size: "6.7-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2796 x 1290-pixel resolution",
    chip: "A16 Bionic", battery_info: "Video playback: up to 26 hours (up to 20 hours streamed)", weight_grams: 201,
    dimensions_mm: "160.9 x 77.8 x 7.80 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111830",
  },
  "iPhone 15 Pro": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2556 x 1179-pixel resolution",
    chip: "A17 Pro", battery_info: "Video playback: up to 23 hours (up to 20 hours streamed)", weight_grams: 187,
    dimensions_mm: "146.6 x 70.6 x 8.25 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111829",
  },
  "iPhone 15 Pro Max": {
    screen_size: "6.7-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2796 x 1290-pixel resolution",
    chip: "A17 Pro", battery_info: "Video playback: up to 29 hours (up to 25 hours streamed)", weight_grams: 221,
    dimensions_mm: "159.9 x 76.7 x 8.25 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/111828",
  },
  "iPhone 16": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2556 x 1179-pixel resolution",
    chip: "A18", battery_info: "Video playback: up to 22 hours", weight_grams: 170,
    dimensions_mm: "147.6 x 71.6 x 7.80 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/121029",
  },
  "iPhone 16 Plus": {
    screen_size: "6.7-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2796 x 1290-pixel resolution",
    chip: "A18", battery_info: "Video playback: up to 27 hours (up to 24 hours streamed)", weight_grams: 199,
    dimensions_mm: "160.9 x 77.8 x 7.80 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/121030",
  },
  "iPhone 16 Pro": {
    screen_size: "6.3-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2622 x 1206-pixel resolution",
    chip: "A18 Pro", battery_info: "Video playback: up to 27 hours (up to 22 hours streamed)", weight_grams: 199,
    dimensions_mm: "149.6 x 71.5 x 8.25 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/121031",
  },
  "iPhone 16 Pro Max": {
    screen_size: "6.9-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2868 x 1320-pixel resolution",
    chip: "A18 Pro", battery_info: "Video playback: up to 33 hours (up to 29 hours streamed)", weight_grams: 227,
    dimensions_mm: "163.0 x 77.6 x 8.25 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/121032",
  },
  "iPhone 16e": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2532 x 1170-pixel resolution",
    chip: "A18", battery_info: "Video playback: up to 26 hours", weight_grams: 167,
    dimensions_mm: "146.7 x 71.5 x 7.80 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/122208",
  },
  "iPhone 17": {
    screen_size: "6.3-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2622 x 1206-pixel resolution",
    chip: "A19", battery_info: "Video playback: up to 30 hours (up to 27 hours streamed)", weight_grams: 177,
    dimensions_mm: "149.6 x 71.5 x 7.95 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/125089",
  },
  // Zie noot bovenaan — specs van het echte "iPhone Air".
  "iPhone 17 Air": {
    screen_size: "6.5-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2736 x 1260-pixel resolution",
    chip: "A19 Pro", battery_info: "Video playback: up to 27 hours (tot 40 uur met de iPhone Air MagSafe Battery, los verkrijgbaar)",
    weight_grams: 165, dimensions_mm: "156.2 x 74.7 x 5.64 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/125092",
  },
  "iPhone 17 Pro": {
    screen_size: "6.3-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2622 x 1206-pixel resolution",
    chip: "A19 Pro", battery_info: "Video playback: up to 33 hours (up to 30 hours streamed)", weight_grams: 206,
    dimensions_mm: "150.0 x 71.9 x 8.75 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/125090",
  },
  "iPhone 17 Pro Max": {
    screen_size: "6.9-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2868 x 1320-pixel resolution",
    chip: "A19 Pro", battery_info: "Video playback: up to 39 hours (up to 35 hours streamed)", weight_grams: 233,
    dimensions_mm: "163.4 x 78.0 x 8.75 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/125091",
  },
  "iPhone 17e": {
    screen_size: "6.1-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2532 x 1170-pixel resolution",
    chip: "A19", battery_info: "Video playback: up to 26 hours (up to 21 hours streamed)", weight_grams: 169,
    dimensions_mm: "146.7 x 71.5 x 7.80 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/126470",
  },
  "iPhone 18 Pro": {
    screen_size: "6.3-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2622 x 1206-pixel resolution",
    chip: "A20 Pro", battery_info: "Video playback: up to 36 hours (up to 33 hours streamed)", weight_grams: 211,
    dimensions_mm: "150.0 x 71.9 x 8.75 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/148590",
  },
  "iPhone 18 Pro Max": {
    screen_size: "6.9-inch", screen_type: "Super Retina XDR OLED display", screen_resolution: "2868 x 1320-pixel resolution",
    chip: "A20 Pro", battery_info: "Video playback: up to 45 hours (up to 40 hours streamed)", weight_grams: 249,
    dimensions_mm: "163.4 x 78.0 x 8.75 mm", connector_type: "USB-C", water_resistance: "IP68",
    source_url: "https://support.apple.com/en-us/148591",
  },
  "iPhone SE (2022)": {
    screen_size: "4.7-inch", screen_type: "Retina HD LCD display (IPS)", screen_resolution: "1334 x 750-pixel resolution",
    chip: "A15 Bionic", battery_info: "Video playback: up to 15 hours; Audio playback: up to 50 hours", weight_grams: 144,
    dimensions_mm: "138.4 x 67.3 x 7.3 mm", connector_type: "Lightning", water_resistance: "IP67",
    source_url: "https://support.apple.com/en-us/111866",
  },
};

// ---------------------------------------------------------------------------
// iPad — sleutel = exacte IPAD_MODEL_OPTIONS-waarde uit registry.ts. Let op:
// "screen_size" wordt hier bewust NIET meegenomen bij het auto-aanvullen
// (zie getModelAutofillSpecs) — dat veld heeft een eigen vaste dropdown
// (IPAD_SCREEN_SIZE_OPTIONS) die al naar GoedGeplaatst gemapt wordt.
// ---------------------------------------------------------------------------
export const IPAD_SPECS: Record<string, ModelSpec> = {
  "iPad (10th generation)": {
    screen_size: "10.9-inch", screen_type: "Liquid Retina display", screen_resolution: "2360 x 1640-pixel resolution",
    chip: "Apple A14 Bionic", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 477,
    dimensions_mm: "248.6 x 179.5 x 7 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/111840",
  },
  "iPad (11th generation)": {
    screen_size: "11-inch", screen_type: "Liquid Retina display", screen_resolution: "2360 x 1640-pixel resolution",
    chip: "Apple A16", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 477,
    dimensions_mm: "248.6 x 179.5 x 7 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/122240",
  },
  "iPad mini (6th generation)": {
    screen_size: "8.3-inch", screen_type: "Liquid Retina display", screen_resolution: "2266 x 1488-pixel resolution",
    chip: "Apple A15 Bionic", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 293,
    dimensions_mm: "195.4 x 134.8 x 6.3 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/111886",
  },
  "iPad mini (A17 Pro)": {
    screen_size: "8.3-inch", screen_type: "Liquid Retina display", screen_resolution: "2266 x 1488-pixel resolution",
    chip: "Apple A17 Pro", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 293,
    dimensions_mm: "195.4 x 134.8 x 6.3 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/121456",
  },
  "iPad Air 11-inch (M2)": {
    screen_size: "11-inch", screen_type: "Liquid Retina display", screen_resolution: "2360 x 1640-pixel resolution",
    chip: "Apple M2", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 462,
    dimensions_mm: "247.6 x 178.5 x 6.1 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/119894",
  },
  "iPad Air 13-inch (M2)": {
    screen_size: "13-inch", screen_type: "Liquid Retina display", screen_resolution: "2732 x 2048-pixel resolution",
    chip: "Apple M2", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 617,
    dimensions_mm: "280.6 x 214.9 x 6.1 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/119893",
  },
  "iPad Air 11-inch (M3)": {
    screen_size: "11-inch", screen_type: "Liquid Retina display", screen_resolution: "2360 x 1640-pixel resolution",
    chip: "Apple M3", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 460,
    dimensions_mm: "247.6 x 178.5 x 6.1 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/122241",
  },
  "iPad Air 13-inch (M3)": {
    screen_size: "13-inch", screen_type: "Liquid Retina display", screen_resolution: "2732 x 2048-pixel resolution",
    chip: "Apple M3", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 616,
    dimensions_mm: "280.6 x 214.9 x 6.1 mm", connector_type: "USB-C", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/122242",
  },
  "iPad Pro 11-inch (M2)": {
    screen_size: "11-inch", screen_type: "Liquid Retina display", screen_resolution: "2388 x 1668-pixel resolution",
    chip: "Apple M2", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 466,
    dimensions_mm: "247.6 x 178.5 x 5.9 mm", connector_type: "USB-C (Thunderbolt / USB 4)", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/111842",
  },
  "iPad Pro 12.9-inch (M2)": {
    screen_size: "12.9-inch", screen_type: "Liquid Retina XDR display (mini-LED)", screen_resolution: "2732 x 2048-pixel resolution",
    chip: "Apple M2", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 682,
    dimensions_mm: "280.6 x 214.9 x 6.4 mm", connector_type: "USB-C (Thunderbolt / USB 4)", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/111841",
  },
  "iPad Pro 11-inch (M4)": {
    screen_size: "11-inch", screen_type: "Ultra Retina XDR display (tandem OLED)", screen_resolution: "2420 x 1668-pixel resolution",
    chip: "Apple M4", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 444,
    dimensions_mm: "249.7 x 177.5 x 5.3 mm", connector_type: "USB-C (Thunderbolt / USB 4)", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/119892",
  },
  "iPad Pro 13-inch (M4)": {
    screen_size: "13-inch", screen_type: "Ultra Retina XDR display (tandem OLED)", screen_resolution: "2752 x 2064-pixel resolution",
    chip: "Apple M4", battery_info: "Up to 10 hours of surfing the web on Wi-Fi or watching video", weight_grams: 579,
    dimensions_mm: "281.6 x 215.5 x 5.1 mm", connector_type: "USB-C (Thunderbolt / USB 4)", water_resistance: "Geen officiële IP-classificatie",
    source_url: "https://support.apple.com/119891",
  },
};

// ---------------------------------------------------------------------------
// Apple Watch — sleutel = exacte WATCH_SERIES_OPTIONS-waarde. case_sizes en
// connectivity worden NIET hier beheerd (al bestaande, per-item ingevulde
// velden watch_case_size / watch_connectivity) — alleen de modelvaste specs.
// ---------------------------------------------------------------------------
export const WATCH_SPECS: Record<string, ModelSpec> = {
  "Series 9": {
    screen_type: "Always-On Retina LTPO OLED display", chip: "S9 SiP",
    battery_info: "Up to 18 hours of normal use; up to 36 hours in Low Power Mode", weight_grams: 31.9,
    water_resistance: "50 meter (zwemvast), ISO-norm 22810:2010; IP6X stofbestendig",
    source_url: "https://support.apple.com/111833",
  },
  "Series 10": {
    screen_type: "LTPO3 OLED Always-On Retina display", chip: "S10 SiP",
    battery_info: "Up to 18 hours of normal use; up to 36 hours in Low Power Mode", weight_grams: 30,
    water_resistance: "50 meter (zwemvast), ISO-norm 22810:2010; IP6X stofbestendig",
    source_url: "https://support.apple.com/121202",
  },
  "Series 11": {
    screen_type: "Always-On Retina display met wide-angle OLED's en LTPO", chip: "S10 chip",
    battery_info: "Up to 24 hours of normal use; up to 38 hours in Low Power Mode", weight_grams: 30.3,
    water_resistance: "50 meter (zwemvast), ISO-norm 22810:2010; IP6X stofbestendig",
    source_url: "https://support.apple.com/125093",
  },
  "SE 2": {
    screen_type: "Retina LTPO OLED display (Ion-X voorglas)", chip: "S8 SiP",
    battery_info: "Up to 18 hours of normal use", weight_grams: 26.4,
    water_resistance: "50 meter (zwemvast), ISO-norm 22810:2010",
    source_url: "https://support.apple.com/111853",
  },
  "SE 3": {
    screen_type: "Always-On Retina display met OLED en LTPO", chip: "S10 SiP",
    battery_info: "Up to 18 hours of normal use; up to 32 hours in Low Power Mode", weight_grams: 26.3,
    water_resistance: "50 meter (zwemvast), ISO-norm 22810:2010",
    source_url: "https://support.apple.com/125094",
  },
  "Ultra 2": {
    screen_type: "Always-On Retina LTPO2 OLED display (vlak saffierglas)", chip: "S9 SiP",
    battery_info: "Up to 36 hours of normal use; up to 72 hours in Low Power Mode", weight_grams: 61.4,
    water_resistance: "100 meter, ISO-norm 22810:2010; EN13319 sportduiken tot 40m",
    source_url: "https://support.apple.com/111832",
  },
  "Ultra 3": {
    screen_type: "Always-On Retina display met wide-angle OLED's en LTPO3 (vlak saffierglas)", chip: "S10 chip",
    battery_info: "Up to 42 hours of normal use; up to 72 hours in Low Power Mode", weight_grams: 61.6,
    water_resistance: "100 meter, ISO-norm 22810:2010; sportduiken tot 40 meter",
    source_url: "https://support.apple.com/125095",
  },
};

// ---------------------------------------------------------------------------
// Mac-familie (MacBook/iMac/Mac mini) — sleutel is GEEN registry.ts-dropdown-
// waarde (die blijft grof: "MacBook Air", "iMac", ...), maar een samengestelde
// "<model> <chip> [<scherm>]"-sleutel die lookupMacSpecs fuzzy matcht op de
// al bestaande "model" + "chip" (+ evt. "screen_size") velden.
// ---------------------------------------------------------------------------
export const MAC_SPECS: Record<string, ModelSpec> = {
  "MacBook Air M1": {
    screen_size: "13.3-inch", screen_type: "Retina LED-backlit IPS display", screen_resolution: "2560 x 1600, 227 ppi",
    chip: "Apple M1", ram_options: "8GB, 16GB unified memory",
    battery_info: "Up to 15 hours wireless web; up to 18 hours Apple TV app movie playback", weight_grams: 1290,
    dimensions_mm: "304.1 x 212.4 mm (breedte x diepte; hoogte loopt taps van 4.1 tot 16.1 mm)",
    connector_type: "Twee USB-C-poorten (Thunderbolt 3 / USB 4, tot 40Gb/s); 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111883",
  },
  "MacBook Air M2 13-inch": {
    screen_size: "13.6-inch", screen_type: "Liquid Retina display", screen_resolution: "2560 x 1664, 224 ppi",
    chip: "Apple M2", ram_options: "8GB, 16GB, 24GB unified memory",
    battery_info: "Up to 18 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 1240,
    dimensions_mm: "11.3 x 304.1 x 215 mm", connector_type: "MagSafe 3; 3,5mm koptelefoonaansluiting; twee Thunderbolt/USB 4-poorten",
    source_url: "https://support.apple.com/en-us/111867",
  },
  "MacBook Air M2 15-inch": {
    screen_size: "15.3-inch", screen_type: "Liquid Retina display", screen_resolution: "2880 x 1864, 224 ppi",
    chip: "Apple M2", ram_options: "8GB, 16GB, 24GB unified memory",
    battery_info: "Up to 18 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 1510,
    dimensions_mm: "11.5 x 340.4 x 237.6 mm", connector_type: "Twee Thunderbolt/USB 4-poorten; MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111346",
  },
  "MacBook Air M3 13-inch": {
    screen_size: "13.6-inch", screen_type: "Liquid Retina display", screen_resolution: "2560 x 1664, 224 ppi",
    chip: "Apple M3", ram_options: "8GB, 16GB, 24GB unified memory",
    battery_info: "Up to 18 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 1240,
    dimensions_mm: "11.3 x 304.1 x 215 mm", connector_type: "MagSafe 3; 3,5mm koptelefoonaansluiting; twee Thunderbolt/USB 4-poorten",
    source_url: "https://support.apple.com/en-us/118551",
  },
  "MacBook Air M3 15-inch": {
    screen_size: "15.3-inch", screen_type: "Liquid Retina display", screen_resolution: "2880 x 1864, 224 ppi",
    chip: "Apple M3", ram_options: "8GB, 16GB, 24GB unified memory",
    battery_info: "Up to 18 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 1510,
    dimensions_mm: "11.5 x 340.4 x 237.6 mm", connector_type: "Twee Thunderbolt/USB 4-poorten; MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/118552",
  },
  "MacBook Air M4 13-inch": {
    screen_size: "13.6-inch", screen_type: "Liquid Retina display", screen_resolution: "2560 x 1664, 224 ppi",
    chip: "Apple M4", ram_options: "16GB, 24GB, 32GB unified memory",
    battery_info: "Up to 18 hours video streaming; up to 15 hours wireless web", weight_grams: 1240,
    dimensions_mm: "11.3 x 304.1 x 215 mm", connector_type: "Twee Thunderbolt 4-poorten (USB-C); MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/122209",
  },
  "MacBook Air M4 15-inch": {
    screen_size: "15.3-inch", screen_type: "Liquid Retina display", screen_resolution: "2880 x 1864, 224 ppi",
    chip: "Apple M4", ram_options: "16GB, 24GB, 32GB unified memory",
    battery_info: "Up to 18 hours video streaming; up to 15 hours wireless web", weight_grams: 1510,
    dimensions_mm: "11.5 x 340.4 x 237.6 mm", connector_type: "Twee Thunderbolt 4-poorten (USB-C); MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/122210",
  },
  "MacBook Pro M1 Pro 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M1 Pro", ram_options: "16GB, 32GB unified memory",
    battery_info: "Up to 17 hours Apple TV app movie playback; up to 11 hours wireless web", weight_grams: 1600,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Drie Thunderbolt 4-poorten; HDMI; SDXC-kaartsleuf; MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111902",
  },
  "MacBook Pro M1 Max 16-inch": {
    screen_size: "16.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3456 x 2234, 254 ppi",
    chip: "Apple M1 Max", ram_options: "32GB, 64GB unified memory",
    battery_info: "Up to 21 hours Apple TV app movie playback; up to 14 hours wireless web", weight_grams: 2200,
    dimensions_mm: "16.8 x 355.7 x 248.1 mm", connector_type: "Drie Thunderbolt 4-poorten; HDMI; SDXC-kaartsleuf; MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111901",
  },
  "MacBook Pro M2 Pro 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M2 Pro", ram_options: "16GB, 32GB unified memory",
    battery_info: "Up to 18 hours Apple TV app movie playback; up to 12 hours wireless web", weight_grams: 1600,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Drie Thunderbolt 4-poorten; HDMI; SDXC-kaartsleuf; MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111340",
  },
  "MacBook Pro M2 Max 16-inch": {
    screen_size: "16.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3456 x 2234, 254 ppi",
    chip: "Apple M2 Max", ram_options: "32GB, 64GB, 96GB unified memory (96GB vereist 38-core GPU)",
    battery_info: "Up to 22 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 2160,
    dimensions_mm: "16.8 x 355.7 x 248.1 mm", connector_type: "Drie Thunderbolt 4-poorten; HDMI; SDXC-kaartsleuf; MagSafe 3; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111838",
  },
  "MacBook Pro M3 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M3", ram_options: "8GB, 16GB, 24GB unified memory",
    battery_info: "Up to 22 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 1550,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Twee Thunderbolt/USB 4-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/117735",
  },
  "MacBook Pro M3 Pro 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M3 Pro", ram_options: "18GB, 36GB unified memory",
    battery_info: "Up to 18 hours Apple TV app movie playback; up to 12 hours wireless web", weight_grams: 1610,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Drie Thunderbolt 4-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/117736",
  },
  "MacBook Pro M3 Max 16-inch": {
    screen_size: "16.2-inch", screen_type: "Liquid Retina XDR display", screen_resolution: "3456 x 2234, 254 ppi",
    chip: "Apple M3 Max", ram_options: "36GB, 48GB, 64GB, 128GB unified memory (48GB+ vereist 16-core CPU)",
    battery_info: "Up to 22 hours Apple TV app movie playback; up to 15 hours wireless web", weight_grams: 2160,
    dimensions_mm: "16.8 x 355.7 x 248.1 mm", connector_type: "Drie Thunderbolt 4-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/117737",
  },
  "MacBook Pro M4 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz; optioneel nano-texture glas)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M4", ram_options: "16GB, 24GB, 32GB unified memory",
    battery_info: "Up to 24 hours video streaming; up to 16 hours wireless web (72,4Wh accu)", weight_grams: 1550,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Drie Thunderbolt 4-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/121552",
  },
  "MacBook Pro M4 Pro 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (optioneel nano-texture glas)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M4 Pro", ram_options: "24GB, 48GB unified memory",
    battery_info: "Up to 22 hours video streaming; up to 14 hours wireless web (72,4Wh accu)", weight_grams: 1600,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Drie Thunderbolt 5-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/121553",
  },
  "MacBook Pro M4 Max 16-inch": {
    screen_size: "16.2-inch", screen_type: "Liquid Retina XDR display (optioneel nano-texture glas)", screen_resolution: "3456 x 2234, 254 ppi",
    chip: "Apple M4 Max", ram_options: "36GB, 48GB, 64GB, 128GB unified memory (48GB+ vereist 16-core CPU)",
    battery_info: "Up to 21 hours video streaming; up to 14 hours wireless web (100Wh accu)", weight_grams: 2150,
    dimensions_mm: "16.8 x 355.7 x 248.1 mm", connector_type: "Drie Thunderbolt 5-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/121554",
  },
  // Dit is de BASIS M5 14" (support.apple.com/en-us/125405, "Year introduced:
  // 2025"). Apple heeft daarnaast losse M5 Pro/Max-pagina's (14"/16", en een
  // "PROLED XDR" tandem-OLED-variant) die niet in deze dataset zitten — als
  // een advertentie expliciet M5 Pro/Max is, dit record even handmatig
  // controleren/aanvullen.
  "MacBook Pro M5 14-inch": {
    screen_size: "14.2-inch", screen_type: "Liquid Retina XDR display (ProMotion tot 120Hz)", screen_resolution: "3024 x 1964, 254 ppi",
    chip: "Apple M5", ram_options: "16GB, 24GB, 32GB unified memory",
    battery_info: "Up to 24 hours video streaming; up to 16 hours wireless web", weight_grams: 1550,
    dimensions_mm: "15.5 x 312.6 x 221.2 mm", connector_type: "Drie Thunderbolt 4-poorten; MagSafe 3; HDMI; SDXC-kaartsleuf; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/125405",
  },
  "iMac 2021 M1 24-inch": {
    screen_size: "24-inch (23,5-inch zichtbaar)", screen_type: "4.5K Retina display", screen_resolution: "4480 x 2520, 218 ppi",
    chip: "Apple M1", ram_options: "8GB, 16GB unified memory", weight_grams: 4460,
    dimensions_mm: "461 x 547 mm (H x B); voetstukdiepte 147 mm — Apple publiceert geen totale bodydiepte",
    connector_type: "Twee Thunderbolt/USB 4-poorten; twee USB 3-poorten; 3,5mm koptelefoonaansluiting; Gigabit Ethernet",
    source_url: "https://support.apple.com/en-us/111895",
  },
  "iMac M3 24-inch": {
    screen_size: "24-inch (23,5-inch zichtbaar)", screen_type: "4.5K Retina display", screen_resolution: "4480 x 2520, 218 ppi",
    chip: "Apple M3", ram_options: "8GB, 16GB, 24GB unified memory", weight_grams: 4480,
    dimensions_mm: "461 x 547 mm (H x B); voetstukdiepte 147 mm — Apple publiceert geen totale bodydiepte",
    connector_type: "Twee Thunderbolt/USB 4-poorten; twee USB 3-poorten; 3,5mm koptelefoonaansluiting; Gigabit Ethernet",
    source_url: "https://support.apple.com/en-us/117734",
  },
  "iMac M4 24-inch": {
    screen_size: "24-inch (23,5-inch zichtbaar)", screen_type: "4.5K Retina display (optioneel nano-texture glas)", screen_resolution: "4480 x 2520, 218 ppi",
    chip: "Apple M4", ram_options: "16GB, 24GB, 32GB unified memory", weight_grams: 4440,
    dimensions_mm: "461 x 547 mm (H x B); voetstukdiepte 147 mm — Apple publiceert geen totale bodydiepte",
    connector_type: "Vier Thunderbolt 4-poorten (USB-C); 3,5mm koptelefoonaansluiting; Gigabit Ethernet",
    source_url: "https://support.apple.com/en-us/121557",
  },
  "Mac mini M1": {
    chip: "Apple M1", ram_options: "8GB, 16GB unified memory", weight_grams: 1200,
    dimensions_mm: "36 x 197 x 197 mm", connector_type: "Twee Thunderbolt/USB 4-poorten (USB-C); twee USB-A-poorten; HDMI; Gigabit Ethernet; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111894",
  },
  "Mac mini M2": {
    chip: "Apple M2", ram_options: "8GB, 16GB, 24GB unified memory", weight_grams: 1180,
    dimensions_mm: "35.8 x 197 x 197 mm", connector_type: "Twee Thunderbolt 4-poorten (USB-C); twee USB-A-poorten; HDMI; Gigabit Ethernet; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111837",
  },
  "Mac mini M2 Pro": {
    chip: "Apple M2 Pro", ram_options: "16GB, 32GB unified memory", weight_grams: 1280,
    dimensions_mm: "35.8 x 197 x 197 mm", connector_type: "Vier Thunderbolt 4-poorten (USB-C); twee USB-A-poorten; HDMI; Gigabit Ethernet; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/111837",
  },
  "Mac mini M4": {
    chip: "Apple M4", ram_options: "16GB, 24GB, 32GB unified memory", weight_grams: 670,
    dimensions_mm: "50 x 127 x 127 mm", connector_type: "Drie Thunderbolt 4-poorten (achter) + twee USB-C/USB 3 (voor); HDMI; Gigabit Ethernet; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/121555",
  },
  "Mac mini M4 Pro": {
    chip: "Apple M4 Pro", ram_options: "24GB, 48GB, 64GB unified memory", weight_grams: 730,
    dimensions_mm: "50 x 127 x 127 mm", connector_type: "Drie Thunderbolt 5-poorten (achter) + twee USB-C/USB 3 (voor); HDMI; Gigabit Ethernet; 3,5mm koptelefoonaansluiting",
    source_url: "https://support.apple.com/en-us/121555",
  },
};

/** Welk veld identificeert "het model" voor een producttype, voor auto-aanvullen. */
export function getModelKeyField(productType: string): string | null {
  if (productType === "iPhone" || productType === "iPad") return "model";
  if (productType === "Apple Watch") return "watch_series";
  return null; // Mac-familie: zie lookupMacSpecs, getriggerd op "chip" i.p.v. "model".
}

/** Velden die vanuit de dataset auto-aangevuld mogen worden — nooit screen_size (extern gemapt). */
const AUTOFILL_FIELDS: (keyof ModelSpec)[] = [
  "screen_type", "screen_resolution", "chip", "battery_info", "weight_grams", "dimensions_mm", "connector_type", "water_resistance", "ram_options",
];

function pickAutofillFields(spec: ModelSpec | undefined): Partial<Record<string, string | number>> {
  if (!spec) return {};
  const out: Partial<Record<string, string | number>> = {};
  for (const key of AUTOFILL_FIELDS) {
    const value = spec[key];
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Specs opzoeken voor iPhone/iPad/Apple Watch — directe match op de dropdown-waarde. */
export function getModelAutofillSpecs(productType: string, modelValue: string): Partial<Record<string, string | number>> {
  if (!modelValue) return {};
  if (productType === "iPhone") return pickAutofillFields(IPHONE_SPECS[modelValue]);
  if (productType === "iPad") return pickAutofillFields(IPAD_SPECS[modelValue]);
  if (productType === "Apple Watch") return pickAutofillFields(WATCH_SPECS[modelValue]);
  return {};
}

/**
 * Mac-familie (MacBook/iMac/Mac mini): "model" blijft een grove dropdown
 * (MacBook Air/Pro, iMac, Mac Mini) — de chip (al verplicht, vrije tekst) en
 * eventueel het schermformaat bepalen samen welk specs-record het beste past.
 * Best-effort fuzzy match: zoekt een MAC_SPECS-sleutel die met `model` begint
 * en de chip-naam bevat; bij meerdere treffers (bv. MacBook Air M2 13"/15")
 * wordt, als screenSize gekozen is, de sleutel met dat formaat geprefereerd,
 * anders de eerst gevonden (kleinste/basis) variant.
 */
// Generieke dropdown-waarden die ook het voorvoegsel zijn van een specifieker
// model in dezelfde lijst ("MacBook" vs "MacBook Air"/"MacBook Pro", "iMac"
// vs "iMac Pro") — zonder deze uitsluiting zou kiezen voor het grove "MacBook"
// per ongeluk ook "MacBook Air ..."/"MacBook Pro ..."-specs matchen.
const MAC_MODEL_EXCLUDE_SIBLINGS: Record<string, string[]> = {
  macbook: ["macbook air", "macbook pro"],
  imac: ["imac pro"],
};

export function lookupMacSpecs(model: string, chip: string, screenSize?: string): Partial<Record<string, string | number>> {
  if (!model || !chip) return {};
  const chipNorm = chip.trim().toLowerCase();
  const modelNorm = model.trim().toLowerCase();
  const excludedSiblings = MAC_MODEL_EXCLUDE_SIBLINGS[modelNorm] || [];
  const candidates = Object.entries(MAC_SPECS).filter(([key]) => {
    const keyNorm = key.toLowerCase();
    if (excludedSiblings.some((sibling) => keyNorm.startsWith(sibling))) return false;
    return keyNorm.startsWith(modelNorm) && keyNorm.includes(chipNorm);
  });
  if (candidates.length === 0) return {};
  if (screenSize) {
    const sizeDigits = screenSize.replace(/[^0-9]/g, "");
    const sizeMatch = candidates.find(([key]) => sizeDigits && key.includes(sizeDigits));
    if (sizeMatch) return pickAutofillFields(sizeMatch[1]);
  }
  return pickAutofillFields(candidates[0][1]);
}

/**
 * Centrale auto-aanvul-logica voor de admin-formulieren (ActionExtension.jsx
 * en BlockExtension.jsx): geef het huidige producttype, het gewijzigde veld +
 * nieuwe waarde en de huidige formulierwaarden mee, krijg de waarden terug
 * MET eventueel aangevulde specs — bestaande, al ingevulde velden worden
 * nooit overschreven.
 */
export function applyModelAutofill(
  productType: string,
  changedKey: string,
  changedValue: string,
  nextValues: Record<string, string>,
): Record<string, string> {
  const modelKeyField = getModelKeyField(productType);
  let autofill: Partial<Record<string, string | number>> = {};
  if (modelKeyField && changedKey === modelKeyField) {
    autofill = getModelAutofillSpecs(productType, changedValue);
  } else if (
    (productType === "MacBook" || productType === "iMac" || productType === "Mac mini") &&
    (changedKey === "chip" || changedKey === "screen_size")
  ) {
    const model = nextValues.model;
    const chip = changedKey === "chip" ? changedValue : nextValues.chip;
    const screenSize = changedKey === "screen_size" ? changedValue : nextValues.screen_size;
    autofill = lookupMacSpecs(model || "", chip || "", screenSize);
  }
  if (Object.keys(autofill).length === 0) return nextValues;
  const merged = { ...nextValues };
  for (const [k, v] of Object.entries(autofill)) {
    if (!merged[k]) merged[k] = String(v);
  }
  return merged;
}
