import { readDescriptionNumbers } from "@/lib/marktplaats/descriptionGenerator";
import { MKT_NAMESPACE } from "@/lib/shopify/metafields";
import { getProduct, getProductDescriptionByHandle, setProductMetafields, type ShopifyListingData, updateProduct } from "@/lib/shopify/client";

const copyHandleSuffix = /-(?:kopie|copy)(?:-\d+)?$/i;

function cosmeticClause(title: string): string {
  return title.split("/").slice(1).map((part) => part.replace(/\s*\((?:kopie|copy)\)\s*$/i, "").trim())
    .find((part) => /^(?:krasvrij(?: scherm| glas)?|zeer net(?:te staat)?|licht gebruikt)$/i.test(part)) ?? "";
}

function cosmeticLine(html: string) {
  const candidates = [...html.matchAll(/(<(li|p)\b[^>]*>)([^]*?)(<\/\2\s*>)/gi)].filter((match) =>
    /^(?:cosmetische staat\s*:|zeer net(?:te staat)?\b|licht gebruikt\b|krasvrij\b)/i.test(
      match[3].replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").trim()
    )
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}

export function replaceCopiedCosmeticLine(title: string, description: string, sourceTitle: string, sourceDescription: string): string {
  const requested = cosmeticClause(title);
  if (!/^krasvrij(?: scherm| glas)?$/i.test(requested) || /^krasvrij/i.test(cosmeticClause(sourceTitle))) return description;
  const copied = cosmeticLine(description);
  const original = cosmeticLine(sourceDescription);
  if (!copied || !original || copied[3] !== original[3]) return description;

  const label = /^cosmetische staat\s*:/i.test(copied[3].replace(/<[^>]*>/g, "").trim()) ? "Cosmetische staat: " : "";
  const value = requested[0].toUpperCase() + requested.slice(1).toLowerCase();
  const start = copied.index! + copied[1].length;
  return description.slice(0, start) + label + value + description.slice(start + copied[3].length);
}

const batteryMarker = "duplicate_battery_sync_owner";
const titleBatteryPattern = /(\/\s*)(100|[1-9]?\d)(\s*%\s*batt(?:erij(?:conditie|capaciteit)?)?\.?)(?=\s*(?:\/|\((?:kopie|copy)\)\s*$|$))/i;
const copyNameSuffix = /\s*\((?:kopie|copy)\)\s*$/i;

function batteryLine(html: string) {
  const lines = [...html.matchAll(/(<(li|p)\b[^>]*>)([^]*?)(<\/\2\s*>)/gi)]
    .filter((match) => readDescriptionNumbers(match[0]).battery_percentage);
  return lines.length === 1 ? lines[0] : undefined;
}

export function syncCopiedBattery(
  title: string,
  description: string,
  source: { title: string; descriptionHtml: string },
  initialized: boolean
): { title: string; description: string; resolved: boolean } {
  const currentTitleBattery = title.match(titleBatteryPattern)?.[2];
  const currentLine = batteryLine(description);
  const currentBattery = currentLine && readDescriptionNumbers(currentLine[0]).battery_percentage;
  if (!currentBattery || currentTitleBattery === currentBattery) return { title, description, resolved: false };

  const sourceLine = batteryLine(source.descriptionHtml);
  const sourceTitleBattery = source.title.match(titleBatteryPattern)?.[2];
  if (!initialized && currentTitleBattery && currentTitleBattery !== sourceTitleBattery &&
      currentLine && sourceLine && currentLine[3] === sourceLine[3]) {
    const start = currentLine.index! + currentLine[1].length;
    const updatedLine = currentLine[3].replace(/(<[^>]*>)|\b(100|[1-9]?\d)([ \t]*(?:&nbsp;|\u00a0)?[ \t]*%)/gi,
      (match: string, tag: string | undefined, percent: string | undefined, suffix: string | undefined) =>
        !tag && percent === currentBattery ? currentTitleBattery + suffix : match
    );
    if (updatedLine !== currentLine[3]) {
      return {
        title,
        description: description.slice(0, start) + updatedLine + description.slice(start + currentLine[3].length),
        resolved: true,
      };
    }
  }

  if (currentTitleBattery) {
    return { title: title.replace(titleBatteryPattern, (_match, prefix, _percent, suffix) => prefix + currentBattery + suffix), description, resolved: true };
  }
  const copySuffix = title.match(copyNameSuffix)?.[0] ?? "";
  const baseTitle = title.replace(copyNameSuffix, "").trimEnd();
  return { title: `${baseTitle} /${currentBattery}% batt${copySuffix}`, description, resolved: true };
}

const baselineKey = "duplicate_description_baseline";

type DuplicateBaseline = { owner: string; title: string; descriptionHtml: string };

export function duplicateDescriptionBaseline(owner: string, title: string, description: string): DuplicateBaseline {
  return {
    owner,
    title,
    descriptionHtml: [cosmeticLine(description)?.[0], batteryLine(description)?.[0]].filter(Boolean).join("\n"),
  };
}

function readBaseline(value: string | undefined, productId: string): DuplicateBaseline | null {
  try {
    const baseline = JSON.parse(value ?? "null") as DuplicateBaseline | null;
    return baseline?.owner === productId && typeof baseline.title === "string" && typeof baseline.descriptionHtml === "string"
      ? baseline
      : null;
  } catch {
    return null;
  }
}

export async function syncDuplicateProductDescription({ product, structuredFields }: ShopifyListingData): Promise<void> {
  const handle = product.handle ?? "";
  const description = product.body_html ?? "";
  const originalTitle = product.title;
  const productId = String(product.id);
  const baseline = readBaseline(structuredFields[baselineKey], productId);
  const isCopy = baseline || copyHandleSuffix.test(handle) || /\((?:kopie|copy)\)\s*$/i.test(originalTitle);
  if (!isCopy || !description) return;

  const initialized = structuredFields[batteryMarker] === productId;
  const original = !baseline && copyHandleSuffix.test(handle)
    ? await getProductDescriptionByHandle(handle.replace(copyHandleSuffix, ""))
    : null;
  // A native duplicate can be saved with its final title before the first
  // webhook. If its source handle is gone, recognize the old default bullet
  // that Shopify copied alongside that already-edited title.
  const inherited = !baseline && !original &&
    /^krasvrij/i.test(cosmeticClause(originalTitle)) &&
    /^zeer nette staat\b/i.test(cosmeticLine(description)?.[3].replace(/<[^>]*>/g, "").trim() ?? "")
    ? duplicateDescriptionBaseline(productId, "", description)
    : null;
  const source = baseline ?? original ?? inherited;
  const cosmetics = source
    ? replaceCopiedCosmeticLine(originalTitle, description, source.title, source.descriptionHtml)
    : description;
  const battery = source || initialized
    ? syncCopiedBattery(originalTitle, cosmetics, source ?? { title: "", descriptionHtml: "" }, initialized)
    : { title: originalTitle, description, resolved: false };

  const productChanged = battery.title !== originalTitle || battery.description !== description;
  const writes = [];
  if (!baseline) {
    const saved = duplicateDescriptionBaseline(productId, battery.title, battery.description);
    if (saved.descriptionHtml) {
      writes.push({ namespace: MKT_NAMESPACE, key: baselineKey, value: JSON.stringify(saved), type: "json" });
    }
  }
  if (battery.resolved && !initialized) {
    writes.push({ namespace: MKT_NAMESPACE, key: batteryMarker, value: productId, type: "single_line_text_field" });
  }
  if (!productChanged && !writes.length) return;

  const current = await getProduct(productId);
  if (current.title !== originalTitle || current.body_html !== description) return;
  if (productChanged) {
    await updateProduct(productId, {
      ...(battery.title !== originalTitle ? { title: battery.title } : {}),
      ...(battery.description !== description ? { body_html: battery.description } : {}),
    });
    product.title = battery.title;
    product.body_html = battery.description;
  }
  await setProductMetafields(productId, writes);
}
