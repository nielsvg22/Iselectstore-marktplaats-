// Admin-only: saves an article draft for a content_plan date (status
// "review" — never auto-published from here). Used by the pilot batch and,
// later, the AI generator.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

interface DraftBody {
  contentPlanId: number;
  handle?: string;
  seoTitle?: string;
  metaDescription?: string;
  htmlContent: string;
  summary?: string;
  faq?: unknown;
  sources?: unknown;
  socialText?: string;
  tags?: string;
  aiProvider?: string;
}

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let body: DraftBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }
  if (!body.contentPlanId || !body.htmlContent) {
    return NextResponse.json({ error: "contentPlanId en htmlContent zijn verplicht." }, { status: 400 });
  }

  const existing = await query<{ version: number }>(
    `SELECT COALESCE(MAX(version), 0) AS version FROM article_draft WHERE content_plan_id = $1`,
    [body.contentPlanId]
  );
  const nextVersion = (existing[0]?.version || 0) + 1;

  const rows = await query<{ id: number }>(
    `INSERT INTO article_draft (content_plan_id, version, handle, seo_title, meta_description, html_content, summary, faq, sources, social_text, tags, ai_provider)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      body.contentPlanId,
      nextVersion,
      body.handle || null,
      body.seoTitle || null,
      body.metaDescription || null,
      body.htmlContent,
      body.summary || null,
      body.faq ? JSON.stringify(body.faq) : null,
      body.sources ? JSON.stringify(body.sources) : null,
      body.socialText || null,
      body.tags || null,
      body.aiProvider || "manual",
    ]
  );
  await query(`UPDATE content_plan SET status = 'review', updated_at = now() WHERE id = $1`, [body.contentPlanId]);

  return NextResponse.json({ ok: true, draftId: rows[0].id, version: nextVersion });
}
