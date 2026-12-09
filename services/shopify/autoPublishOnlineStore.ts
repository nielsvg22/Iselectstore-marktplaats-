import { ShopifyListingData, shopifyGraphQL } from "@/lib/shopify/client";
import { MKT_NAMESPACE } from "@/lib/shopify/metafields";
import { WOOCOMMERCE_SOURCE_KEY, WOOCOMMERCE_SOURCE_VALUE } from "@/lib/woocommerce/config";

const marker = "online_store_activation_processed";
type UserError = { message: string };

export async function autoPublishOnlineStore({ product, structuredFields, customFields }: ShopifyListingData): Promise<void> {
  const id = `gid://shopify/Product/${product.id}`;
  const cutoff = Date.parse(process.env.SHOPIFY_ONLINE_STORE_AUTO_PUBLISH_FROM ?? "");
  const created = Date.parse(product.created_at ?? "");
  if (!Number.isFinite(cutoff) || !Number.isFinite(created) || created < cutoff || product.status !== "active" ||
      structuredFields[marker] === id || customFields[WOOCOMMERCE_SOURCE_KEY] === WOOCOMMERCE_SOURCE_VALUE) return;

  const { publications } = await shopifyGraphQL<{ publications: { nodes: { id: string; name: string }[] } }>(
    "{ publications(first: 50) { nodes { id name } } }"
  );
  const matches = publications.nodes.filter(({ name }) => ["online store", "onlinewinkel", "webshop"].includes(name.trim().toLowerCase()));
  if (matches.length !== 1) throw new Error("Online Store-verkoopkanaal kon niet eenduidig worden gevonden.");
  const publicationId = matches[0].id;

  const { product: current } = await shopifyGraphQL<{ product: { status: string; publishedOnPublication: boolean; metafield: { value: string } | null } | null }>(
    `query OnlineStoreActivation($id: ID!, $publicationId: ID!, $namespace: String!, $key: String!) {
      product(id: $id) {
        status
        publishedOnPublication(publicationId: $publicationId)
        metafield(namespace: $namespace, key: $key) { value }
      }
    }`, { id, publicationId, namespace: MKT_NAMESPACE, key: marker }
  );
  if (current?.status !== "ACTIVE" || current.metafield?.value === id) return;
  if (!current.publishedOnPublication) {
    const { publishablePublish } = await shopifyGraphQL<{ publishablePublish: { userErrors: UserError[] } }>(
      `mutation PublishOnlineStore($id: ID!, $input: [PublicationInput!]!) {
        publishablePublish(id: $id, input: $input) { userErrors { message } }
      }`, { id, input: [{ publicationId }] }
    );
    if (publishablePublish.userErrors.length) throw new Error(publishablePublish.userErrors.map(({ message }) => message).join(", "));
  }

  const { metafieldsSet } = await shopifyGraphQL<{ metafieldsSet: { userErrors: UserError[] } }>(
    `mutation MarkOnlineStoreActivation($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) { userErrors { message } }
    }`, { metafields: [{ ownerId: id, namespace: MKT_NAMESPACE, key: marker, type: "single_line_text_field", value: id }] }
  );
  if (metafieldsSet.userErrors.length) throw new Error(metafieldsSet.userErrors.map(({ message }) => message).join(", "));
}
