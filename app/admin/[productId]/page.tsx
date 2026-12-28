import Link from "next/link";
import { getProduct } from "@/lib/shopify/client";
import { listBadgePresets } from "@/lib/badges/presetsService";
import { DuplicateProductForm } from "./DuplicateProductForm";
import { MarktplaatsPanel } from "./panel";
import { BadgeSelector } from "./BadgeSelector";

export const dynamic = "force-dynamic";

export default async function ProductAdminPage({ params }: { params: { productId: string } }) {
  const [product, presets] = await Promise.all([getProduct(params.productId), listBadgePresets()]);
  const password = process.env.ADMIN_PANEL_PASSWORD || "";

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "32px 20px" }}>
      <Link href="/admin" style={{ color: "#6b7280", fontSize: 13 }}>
        ← Terug naar overzicht
      </Link>
      <h1 style={{ fontSize: 22, marginTop: 8 }}>{product.title}</h1>
      <p style={{ color: "#6b7280", marginTop: 0 }}>Producttype: {product.product_type}</p>

      <BadgeSelector productId={params.productId} presets={presets} password={password} />
      <DuplicateProductForm productId={params.productId} title={product.title} />
      <MarktplaatsPanel shopifyProductId={params.productId} productType={product.product_type} />
    </main>
  );
}
