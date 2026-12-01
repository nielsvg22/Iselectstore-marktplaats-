// Admin-only: generates an AI article draft for one content_plan day.
// Only ever writes an article_draft row (status 'review') — never touches
// Shopify and never publishes. See lib/contentEngine/articleGenerator.ts.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { generateArticleDraft } from "@/lib/contentEngine/articleGenerator";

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
    const result = await generateArticleDraft(body.contentPlanId);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 500 });
  }
}
