import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { getCustomFields, setProductMetafields } from "@/lib/shopify/client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const productId = req.nextUrl.searchParams.get("productId");
  if (!productId) return NextResponse.json({ error: "productId ontbreekt." }, { status: 400 });

  const fields = await getCustomFields(productId);
  return NextResponse.json({ badgeText: fields.badge_text ?? "" });
}

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const body = await req.json().catch(() => ({}));
  const productId = typeof body.productId === "string" ? body.productId : "";
  const value = typeof body.value === "string" ? body.value : "";
  if (!productId) return NextResponse.json({ error: "productId ontbreekt." }, { status: 400 });

  await setProductMetafields(productId, [{ namespace: "custom", key: "badge_text", value, type: "single_line_text_field" }]);
  return NextResponse.json({ ok: true });
}
