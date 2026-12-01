// Picks a REAL product photo from the shop's own Shopify catalogue that
// matches a content_plan article's topic — never a stock/royalty-free photo
// (per the GEO master-plan's "real Shopify product images only" rule).
// Returns null when nothing matches, so the caller falls back to the
// approved branded template (see coverImage.ts).
import { listProducts, ShopifyProduct } from "../shopify/client";

// Ordered so a more specific device family is tried before a broader one
// (e.g. "Apple Watch" before "Watch" would be redundant here, but keeps the
// list explicit and easy to extend).
const DEVICE_KEYWORDS = ["iPhone", "iPad", "MacBook", "Mac mini", "iMac", "Apple Watch", "AirPods"];

function findKeyword(text: string): string | null {
  const lower = text.toLowerCase();
  for (const kw of DEVICE_KEYWORDS) {
    if (lower.includes(kw.toLowerCase())) return kw;
  }
  return null;
}

export interface MatchedProductImage {
  productId: number;
  productTitle: string;
  imageUrl: string;
}

/**
 * Looks for a product whose title or product_type matches a device keyword
 * found in the article's own title/tags, and returns its first image.
 */
export async function findMatchingProductImage(articleTitle: string, tags: string): Promise<MatchedProductImage | null> {
  const keyword = findKeyword(articleTitle) || findKeyword(tags);
  if (!keyword) return null;

  let products: ShopifyProduct[];
  try {
    products = await listProducts(250);
  } catch {
    return null;
  }

  const match = products.find(
    (p) => p.images?.length > 0 && (p.title.toLowerCase().includes(keyword.toLowerCase()) || p.product_type?.toLowerCase().includes(keyword.toLowerCase()))
  );
  if (!match) return null;

  return { productId: match.id, productTitle: match.title, imageUrl: match.images[0].src };
}
