import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { duplicateProductAsDraft } from "@/lib/shopify/client";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const denied = checkAdminPassword(req);
  if (denied) return denied;

  const body = await req.json().catch(() => null);
  const productId = typeof body?.productId === "string" ? body.productId : "";
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  if (!/^\d+$/.test(productId) || !title || [...title].length > 255) {
    return NextResponse.json({ error: "Kies een product en vul een titel van maximaal 255 tekens in." }, { status: 400 });
  }

  try {
    const product = await duplicateProductAsDraft(productId, title);
    if (!product.ok) return NextResponse.json({ error: product.message }, { status: 422 });
    return NextResponse.json({ productId: product.id, adminUrl: product.adminUrl, warnings: product.warnings });
  } catch (error) {
    console.error("Shopify product duplication failed", error);
    return NextResponse.json({
      error: "Shopify bevestigde de kopie niet. Kijk eerst bij Producten of het concept is aangemaakt.",
    }, { status: 502 });
  }
}
