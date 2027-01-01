import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { listCategoryMappings, upsertCategoryMapping } from "@/lib/marktplaats/categoryService";

export const dynamic = "force-dynamic";

/** Read-only: never mutates anything. */
export async function GET() {
  const mappings = await listCategoryMappings();
  return NextResponse.json({ mappings });
}

interface UpsertBody {
  shopifyProductType: string;
  l1CategoryId: string;
  l1CategoryName: string;
  l2CategoryId: string;
  l2CategoryName: string;
}

/**
 * Admin-only write: adds/updates one row in marktplaats_category_mapping
 * (see lib/marktplaats/categoryService.ts). Needed because there was no
 * HTTP-exposed way to seed this table for a new product type — previously
 * it was only ever populated by the Playwright browser-test discovery flow.
 */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: UpsertBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }

  if (!body.shopifyProductType || !body.l1CategoryId || !body.l1CategoryName || !body.l2CategoryId || !body.l2CategoryName) {
    return NextResponse.json({ error: "shopifyProductType, l1CategoryId, l1CategoryName, l2CategoryId en l2CategoryName zijn verplicht." }, { status: 400 });
  }

  await upsertCategoryMapping(body);
  return NextResponse.json({ ok: true });
}
