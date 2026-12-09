import { getProduct, getProductDescriptionByHandle, type ShopifyProduct, updateProduct } from "@/lib/shopify/client";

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

export async function syncDuplicateCosmeticDescription(product: ShopifyProduct): Promise<void> {
  const handle = product.handle ?? "";
  const description = product.body_html ?? "";
  if (!copyHandleSuffix.test(handle) || !/^krasvrij/i.test(cosmeticClause(product.title)) || !description) return;

  const source = await getProductDescriptionByHandle(handle.replace(copyHandleSuffix, ""));
  if (!source) return;
  const updated = replaceCopiedCosmeticLine(product.title, description, source.title, source.descriptionHtml);
  if (updated === description) return;

  // A later Shopify edit may have arrived while resolving the original.
  const current = await getProduct(String(product.id));
  if (current.title !== product.title || current.body_html !== description) return;
  await updateProduct(String(product.id), { body_html: updated });
  product.body_html = updated;
}
