// Admin-only: lists the content calendar with each entry's latest draft
// status, for the review dashboard.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit") || 60), 365);
  const rows = await query(
    `SELECT cp.id, cp.plan_date, cp.title, cp.status,
            ad.id AS draft_id, ad.seo_title, ad.created_at AS draft_created_at,
            pj.shopify_article_id, pj.shopify_blog_id, pj.published_at
     FROM content_plan cp
     LEFT JOIN LATERAL (
       SELECT * FROM article_draft WHERE content_plan_id = cp.id ORDER BY version DESC LIMIT 1
     ) ad ON true
     LEFT JOIN LATERAL (
       SELECT * FROM publish_job WHERE content_plan_id = cp.id ORDER BY id DESC LIMIT 1
     ) pj ON true
     ORDER BY cp.plan_date ASC
     LIMIT $1`,
    [limit]
  );
  return NextResponse.json({ ok: true, plan: rows, shopDomain: process.env.SHOPIFY_STORE_DOMAIN || null });
}
