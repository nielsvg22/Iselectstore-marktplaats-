// Keeps Shopify's own native custom.badge_text metafield definition (the
// field shown on a product's "Metafields" section in Shopify Admin itself,
// separate from the Badges screen in this app) in sync with the badge
// presets managed here — so typing it there also only offers a dropdown of
// the same choices, instead of free text, per Twan's request.
import { getShopifyAccessToken } from "../shopify/tokenService";

async function config() {
  const domain = process.env.SHOPIFY_STORE_DOMAIN;
  const version = process.env.SHOPIFY_API_VERSION || "2024-10";
  if (!domain) throw new Error("SHOPIFY_STORE_DOMAIN not configured");
  const token = await getShopifyAccessToken();
  return { domain, token, version };
}

export async function syncBadgeMetafieldChoices(labels: string[]): Promise<void> {
  const { domain, token, version } = await config();
  const res = await fetch(`https://${domain}/admin/api/${version}/graphql.json`, {
    method: "POST",
    headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `
        mutation($definition: MetafieldDefinitionUpdateInput!) {
          metafieldDefinitionUpdate(definition: $definition) {
            updatedDefinition { id }
            userErrors { field message }
          }
        }
      `,
      variables: {
        definition: {
          namespace: "custom",
          key: "badge_text",
          ownerType: "PRODUCT",
          validations: labels.length > 0 ? [{ name: "choices", value: JSON.stringify(labels) }] : [],
        },
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Shopify metafieldDefinitionUpdate ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  const errors = data?.data?.metafieldDefinitionUpdate?.userErrors;
  if (errors?.length > 0) {
    throw new Error(errors.map((e: { message: string }) => e.message).join("; "));
  }
}
