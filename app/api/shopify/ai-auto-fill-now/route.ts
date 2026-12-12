// Admin UI extension endpoint: the "Info ophalen via AI" button in the
// product-details block (BlockExtension.jsx) calls this to run the same
// photo recognition the products-create/products-update webhook already
// runs automatically (see lib/ai/autoFillFromPhotos.ts), but on demand and
// with an immediate result to show — rather than waiting for the next
// webhook delivery. Same safe rule: only fills fields that are still empty.
import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { handleExtensionOptions } from "@/lib/http/extensionCors";
import { getProduct } from "@/lib/shopify/client";
import { autoFillMissingFieldsFromPhotos } from "@/lib/ai/autoFillFromPhotos";

export const dynamic = "force-dynamic";

export async function OPTIONS(req: NextRequest) {
  return handleExtensionOptions(req);
}

export async function POST(req: NextRequest) {
  const auth = authenticateExtensionRequest(req);
  if (!auth.ok) return auth.response;
  const headers = auth.headers;

  let body: { productId?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige request body." }, { status: 400, headers });
  }
  const productId = body.productId ? String(body.productId) : "";
  if (!productId) return NextResponse.json({ error: "productId is verplicht." }, { status: 400, headers });

  try {
    const product = await getProduct(productId);
    const outcome = await autoFillMissingFieldsFromPhotos(productId, product);
    return NextResponse.json(outcome, { headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message || "Het product kon niet worden geladen." }, { status: 502, headers });
  }
}
