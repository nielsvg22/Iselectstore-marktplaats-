import { resolveListingCondition } from "@/lib/marktplaats/conditionMap";
import { getTemplate } from "@/lib/templates/registry";
import { readDescriptionNumbers, shopifyBodyHtmlToText } from "@/lib/marktplaats/descriptionGenerator";
import { setProductMetafields, type ShopifyListingData } from "@/lib/shopify/client";
import { metafieldTypeFor, STOREFRONT_MIRROR_NAMESPACE } from "@/lib/shopify/metafields";

export async function syncDescriptionNumbers({ product, customFields }: ShopifyListingData): Promise<void> {
  const values = readDescriptionNumbers(product.body_html);
  if (getTemplate(product.product_type)?.fields.some((field) => field.key === "condition")) {
    const condition = resolveListingCondition(
      product.title,
      shopifyBodyHtmlToText(product.body_html ?? "").replace(/<\/?b>/gi, ""),
      "",
    );
    const stored = resolveListingCondition("", "", customFields.condition ?? "");
    if (condition && condition !== stored) {
      switch (condition) {
        case "Nieuw": values.condition = "Nieuw"; break;
        case "Zo goed als nieuw": values.condition = "Als nieuw"; break;
        case "Gebruikt": values.condition = "Zichtbare gebruikssporen"; break;
      }
    }
  }

  const writes = Object.entries(values)
    .filter(([key, value]) => customFields[key] !== value)
    .map(([key, value]) => ({
      namespace: STOREFRONT_MIRROR_NAMESPACE,
      key,
      value,
      type: metafieldTypeFor(key),
    }));
  await setProductMetafields(String(product.id), writes);
}
