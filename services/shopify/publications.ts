import { query } from "@/lib/db";
import { getShopifyAccessToken } from "@/lib/shopify/tokenService";

interface PublicationRow {
  id: string;
  name: string;
}

async function config() {
  const domain = process.env.SHOPIFY_STORE_DOMAIN;
  const version = process.env.SHOPIFY_API_VERSION || "2024-10";
  if (!domain) {
    throw new Error("SHOPIFY_STORE_DOMAIN not configured");
  }
  const token = await getShopifyAccessToken();
  return { domain, token, version };
}

async function shopifyFetch(path: string, init?: RequestInit) {
  const { domain, token, version } = await config();
  const res = await fetch(`https://${domain}/admin/api/${version}${path}`, {
    ...init,
    headers: {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Shopify API ${res.status}: ${body}`);
  }
  return res.json();
}

async function listPublications(): Promise<PublicationRow[]> {
  const { domain, token, version } = await config();
  const res = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: `{
        publications(first: 50) {
          edges {
            node {
              id
              name
            }
          }
        }
      }`,
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Shopify GraphQL ${res.status}: ${body}`);
  }

  const data = await res.json();
  return data?.data?.publications?.edges?.map((e: { node: PublicationRow }) => e.node) || [];
}

async function getPublicationId(nameIncludes: string): Promise<string | null> {
  const publications = await listPublications();
  const match = publications.find((p) => p.name.toLowerCase().includes(nameIncludes));
  return match?.id || null;
}

/** Fetches the Online Store publication ID via GraphQL (REST has no publication list endpoint). */
export async function getOnlineStorePublicationId(): Promise<string | null> {
  return getPublicationId("online store");
}

/** Fetches the "Facebook & Instagram" sales-channel publication ID (the Meta commerce channel app). */
export async function getFacebookInstagramPublicationId(): Promise<string | null> {
  return getPublicationId("facebook");
}

/**
 * Unpublishes a product from the Online Store publication only.
 * Does NOT delete the product. Idempotent: safe to call multiple times.
 */
export async function unpublishFromOnlineStore(productId: string): Promise<void> {
  const numericId = productId.replace(/^gid:\/\/shopify\/Product\//, "").replace(/\.json$/, "");
  const publicationId = await getOnlineStorePublicationId();
  if (!publicationId) {
    throw new Error("Online Store publication niet gevonden");
  }

  const { domain, token, version } = await config();
  const res = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: `
        mutation publishableUnpublish($id: ID!, $input: [PublicationInput!]!) {
          publishableUnpublish(id: $id, input: $input) {
            publishable {
              publishedOnPublication(publicationId: $id)
            }
            userErrors {
              field
              message
            }
          }
        }
      `,
      variables: {
        id: `gid://shopify/Product/${numericId}`,
        input: [{ publicationId }],
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Shopify unpublish ${res.status}: ${body}`);
  }

  const data = await res.json();
  const errors = data?.data?.publishableUnpublish?.userErrors || [];
  if (errors.length > 0) {
    throw new Error(errors.map((e: { message: string }) => e.message).join("; "));
  }

  await query("UPDATE product_lifecycle SET status = 'unpublished', unpublished_at = now(), updated_at = now() WHERE shopify_product_id = $1", [numericId]);
}

async function publishToPublication(productId: string, publicationId: string): Promise<void> {
  const numericId = productId.replace(/^gid:\/\/shopify\/Product\//, "").replace(/\.json$/, "");
  const { domain, token, version } = await config();
  const res = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query: `
        mutation publishablePublish($id: ID!, $input: [PublicationInput!]!) {
          publishablePublish(id: $id, input: $input) {
            publishable {
              publishedOnPublication(publicationId: $id)
            }
            userErrors {
              field
              message
            }
          }
        }
      `,
      variables: {
        id: `gid://shopify/Product/${numericId}`,
        input: [{ publicationId }],
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Shopify publish ${res.status}: ${body}`);
  }

  const data = await res.json();
  const errors = data?.data?.publishablePublish?.userErrors || [];
  if (errors.length > 0) {
    throw new Error(errors.map((e: { message: string }) => e.message).join("; "));
  }
}

export async function publishToOnlineStore(productId: string): Promise<void> {
  const numericId = productId.replace(/^gid:\/\/shopify\/Product\//, "").replace(/\.json$/, "");
  const publicationId = await getOnlineStorePublicationId();
  if (!publicationId) {
    throw new Error("Online Store publication niet gevonden");
  }
  await publishToPublication(productId, publicationId);
  await query("UPDATE product_lifecycle SET status = 'active', updated_at = now() WHERE shopify_product_id = $1", [numericId]);
}

/**
 * Selects the product for the "Facebook & Instagram" sales channel (the
 * Meta commerce channel app) — same channel-selection gap as Online Store
 * (see publishToOnlineStore above), reported live by Twan after noticing the
 * toggle off on a duplicated product. Deliberately does NOT touch
 * product_lifecycle — that table tracks the webshop (Online Store) lifecycle
 * only, unrelated to this channel. Selecting the channel here only makes the
 * product ELIGIBLE for Meta's catalog sync; Meta/Shopify's own catalog
 * pipeline still decides if/when it actually shows up on Facebook/Instagram
 * (e.g. it can still reject a product for missing shipping/GTIN data).
 */
export async function publishToFacebookInstagram(productId: string): Promise<void> {
  const publicationId = await getFacebookInstagramPublicationId();
  if (!publicationId) {
    throw new Error("Facebook & Instagram publication niet gevonden");
  }
  await publishToPublication(productId, publicationId);
}
