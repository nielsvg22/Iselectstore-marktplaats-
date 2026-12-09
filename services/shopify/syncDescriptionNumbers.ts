import { readDescriptionNumbers } from "@/lib/marktplaats/descriptionGenerator";
import { setProductMetafields, type ShopifyListingData } from "@/lib/shopify/client";
import { metafieldTypeFor, STOREFRONT_MIRROR_NAMESPACE } from "@/lib/shopify/metafields";

export async function syncDescriptionNumbers({ product, customFields }: ShopifyListingData): Promise<void> {
  const writes = Object.entries(readDescriptionNumbers(product.body_html))
    .filter(([key, value]) => customFields[key] !== value)
    .map(([key, value]) => ({
      namespace: STOREFRONT_MIRROR_NAMESPACE,
      key,
      value,
      type: metafieldTypeFor(key),
    }));
  await setProductMetafields(String(product.id), writes);
}
