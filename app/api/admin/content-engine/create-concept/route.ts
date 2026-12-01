// Admin-only: pushes an approved draft to Shopify as an UNPUBLISHED
// (published: false) blog article for human review inside Shopify admin.
// Never makes anything live — see lib/contentEngine/publishService.ts.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { createConceptArticle } from "@/lib/contentEngine/publishService";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: { contentPlanId?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  if (!body.contentPlanId) {
    return NextResponse.json({ error: "contentPlanId is verplicht." }, { status: 400 });
  }

  try {
    const result = await createConceptArticle(body.contentPlanId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 500 });
  }
}
