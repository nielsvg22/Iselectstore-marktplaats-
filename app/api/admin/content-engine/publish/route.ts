// Admin-only: the ONLY route that can make a content-engine article live.
// Always a deliberate, one-at-a-time human action — never called by any
// scheduler automatically. See lib/contentEngine/publishService.ts.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { publishApprovedArticle } from "@/lib/contentEngine/publishService";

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
    await publishApprovedArticle(body.contentPlanId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 500 });
  }
}
