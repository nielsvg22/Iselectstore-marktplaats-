import { query } from "../db";

/** Shopify copies metafields on duplication. Only a link for this exact
 * product ID establishes that the old webshop manages it. */
export async function isLinkedWoocommerceProduct(shopifyProductId: string): Promise<boolean> {
  const links = await query(
    "SELECT 1 FROM woocommerce_product_link WHERE shopify_product_id = $1 LIMIT 1",
    [shopifyProductId],
  );
  return links.length > 0;
}
