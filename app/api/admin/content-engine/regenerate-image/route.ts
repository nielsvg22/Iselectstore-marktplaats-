// Admin-only: regenerates and re-uploads just the branded cover image for an
// already-created Shopify concept/published article — used to bring older
// test articles in line after a cover-design change, without recreating the
// article itself. Never changes the article's published state.
import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { query } from "@/lib/db";
import { findMatchingProductImage } from "@/lib/contentEngine/imagePicker";
import { generateCoverImage } from "@/lib/contentEngine/coverImage";
import { updateArticleImage } from "@/lib/shopify/client";

export const dynamic = "force-dynamic";

interface Row {
  shopify_article_id: string;
  shopify_blog_id: string;
  plan_title: string;
  tags: string | null;
}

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

  const rows = await query<Row>(
    `SELECT pj.shopify_article_id, pj.shopify_blog_id, cp.title AS plan_title, ad.tags
     FROM publish_job pj
     JOIN content_plan cp ON cp.id = pj.content_plan_id
     LEFT JOIN LATERAL (SELECT tags FROM article_draft WHERE content_plan_id = pj.content_plan_id ORDER BY version DESC LIMIT 1) ad ON true
     WHERE pj.content_plan_id = $1 AND pj.shopify_article_id IS NOT NULL
     ORDER BY pj.id DESC LIMIT 1`,
    [body.contentPlanId]
  );
  const job = rows[0];
  if (!job) {
    return NextResponse.json({ error: "Geen Shopify-artikel gevonden voor dit contentPlanId." }, { status: 404 });
  }

  try {
    const matched = await findMatchingProductImage(job.plan_title, job.tags || "");
    const category = (job.tags || "")
      .split(",")
      .map((t) => t.trim())
      .find((t) => t && t.toLowerCase() !== "kennisbank");
    const coverImage = await generateCoverImage(matched?.imageUrl || null, job.plan_title, category || null);

    await updateArticleImage(Number(job.shopify_blog_id), Number(job.shopify_article_id), coverImage, "cover.png");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Onbekende fout." }, { status: 500 });
  }
}
