import { ShopifyListingData, setProductMetafields } from "../shopify/client";
import { metafieldTypeFor, STOREFRONT_MIRROR_NAMESPACE } from "../shopify/metafields";
import { getTemplate } from "../templates/registry";
import { genericizeModel } from "../../services/shopify/productIdentity";
import { readDescriptionBattery } from "./descriptionGenerator";

export function deriveListingFields({ product, structuredFields }: ShopifyListingData): Record<string, string> {
  const template = getTemplate(product.product_type);
  if (!template) return {};

  const title = product.title.split("/")[0].replace(/\b\d+(?:[.,]\d+)?\s*(?:GB|TB)\b/gi, "").replace(/\s+/g, " ").trim();
  const model = genericizeModel(title);
  const titleColor = title.slice(model.length).trim();
  const knownColor = template.fields.find(({ key }) => key === "color")?.options?.find(
    (color) => color.toLowerCase() === titleColor.toLowerCase()
  );
  const values = readDescriptionBattery(product.body_html);
  if (model && model.toLowerCase().startsWith(`${product.product_type.toLowerCase()} `)) values.model = model;
  if (titleColor) values.color = knownColor ?? titleColor;

  const usesSim = product.product_type === "iPhone";
  if (usesSim && !structuredFields.sim_type?.trim()) values.sim_type = "Fysieke SIM + eSIM";
  return values;
}

/** Mirror derived values to the fields used by the shop and its stock filters. */
export async function syncShopifyListingFields(listing: ShopifyListingData): Promise<void> {
  const writes = Object.entries(deriveListingFields(listing))
    .filter(([key, value]) => listing.customFields[key] !== value)
    .map(([key, value]) => ({
      namespace: STOREFRONT_MIRROR_NAMESPACE,
      key,
      value,
      type: metafieldTypeFor(key),
    }));
  await setProductMetafields(String(listing.product.id), writes);
}
