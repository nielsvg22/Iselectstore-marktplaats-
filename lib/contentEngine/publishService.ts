// Pushes an approved article_draft to Shopify as an UNPUBLISHED blog article
// (published: false, always) — this never puts anything live. Going live is
// a separate, explicit, human action (publishApprovedArticle), itself gated
// by content_engine_settings.automation_enabled for the future scheduler;
// a human admin can always publish one article by hand regardless of that
// flag, same as any other Shopify blog post.
import { getOrCreateBlog, createBlogArticle, publishBlogArticle } from "../shopify/client";
import { query } from "../db";
import { logSync } from "../logging";
import { findMatchingProductImage } from "./imagePicker";
import { generateCoverImage } from "./coverImage";

const BLOG_HANDLE = "kennisbank";
const BLOG_TITLE = "Kennisbank";

interface DraftRow {
  id: number;
  content_plan_id: number;
  handle: string | null;
  seo_title: string | null;
  meta_description: string | null;
  html_content: string;
  summary: string | null;
  tags: string | null;
  plan_title: string;
}

export async function createConceptArticle(contentPlanId: number): Promise<{ shopifyArticleId: number; shopifyBlogId: number }> {
  const rows = await query<DraftRow>(
    `SELECT ad.id, ad.content_plan_id, ad.handle, ad.seo_title, ad.meta_description, ad.html_content, ad.summary, ad.tags, cp.title AS plan_title
     FROM article_draft ad
     JOIN content_plan cp ON cp.id = ad.content_plan_id
     WHERE ad.content_plan_id = $1
     ORDER BY ad.version DESC
     LIMIT 1`,
    [contentPlanId]
  );
  const draft = rows[0];
  if (!draft) throw new Error(`Geen artikelconcept gevonden voor content_plan_id ${contentPlanId}.`);

  const blog = await getOrCreateBlog(BLOG_HANDLE, BLOG_TITLE);

  // Real Shopify product photo if one matches the topic, else the approved
  // branded template — never a stock/royalty-free photo (see imagePicker.ts
  // and coverImage.ts).
  let coverImage: Buffer | undefined;
  try {
    const matched = await findMatchingProductImage(draft.plan_title, draft.tags || "");
    const category = (draft.tags || "")
      .split(",")
      .map((t) => t.trim())
      .find((t) => t && t.toLowerCase() !== "kennisbank");
    coverImage = await generateCoverImage(matched?.imageUrl || null, draft.plan_title, category || null);
  } catch (err) {
    await logSync({ action: "content_cover_image_failed", message: `plan=${contentPlanId} error=${err instanceof Error ? err.message : String(err)}` }).catch(
      () => {}
    );
  }

  const article = await createBlogArticle(blog.id, {
    title: draft.plan_title,
    handle: draft.handle || undefined,
    bodyHtml: draft.html_content,
    summaryHtml: draft.summary || undefined,
    tags: draft.tags || undefined,
    seoTitle: draft.seo_title || undefined,
    seoDescription: draft.meta_description || undefined,
    published: false,
    coverImage,
  });

  await query(
    `INSERT INTO publish_job (content_plan_id, article_draft_id, status, shopify_article_id, shopify_blog_id)
     VALUES ($1, $2, 'done', $3, $4)`,
    [contentPlanId, draft.id, String(article.id), String(blog.id)]
  );
  await query(`UPDATE content_plan SET status = 'review', updated_at = now() WHERE id = $1`, [contentPlanId]);
  await logSync({ action: "content_concept_created", message: `plan=${contentPlanId} shopify_article=${article.id} (unpublished)` }).catch(() => {});

  return { shopifyArticleId: article.id, shopifyBlogId: blog.id };
}

/** Explicit, human-triggered go-live for ONE article. Never called by the scheduler on its own. */
export async function publishApprovedArticle(contentPlanId: number): Promise<void> {
  const rows = await query<{ shopify_article_id: string; shopify_blog_id: string }>(
    `SELECT shopify_article_id, shopify_blog_id FROM publish_job WHERE content_plan_id = $1 AND shopify_article_id IS NOT NULL ORDER BY id DESC LIMIT 1`,
    [contentPlanId]
  );
  const job = rows[0];
  if (!job) throw new Error(`Geen Shopify-conceptartikel gevonden voor content_plan_id ${contentPlanId} — maak eerst een concept aan.`);

  await publishBlogArticle(Number(job.shopify_blog_id), Number(job.shopify_article_id));
  await query(`UPDATE publish_job SET published_at = now() WHERE content_plan_id = $1`, [contentPlanId]);
  await query(`UPDATE content_plan SET status = 'published', updated_at = now() WHERE id = $1`, [contentPlanId]);
  await logSync({ action: "content_published", message: `plan=${contentPlanId} shopify_article=${job.shopify_article_id}` }).catch(() => {});
}
