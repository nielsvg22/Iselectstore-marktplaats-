// AI-generated article drafts for FUTURE content_plan days. This module only
// ever writes an article_draft row (status 'review') — it never creates a
// Shopify article and never publishes anything. Pushing to Shopify as a
// concept is a separate, explicit step (publishService.createConceptArticle);
// going live is a further, separate human action (publishApprovedArticle).
//
// Quality rules enforced via the prompt (per the GEO master-plan spec):
// - Dutch, je-vorm, no emoji, no invented facts/reviews/prices/guarantees.
// - "Kort antwoord" first, then "Waar moet je op letten?", a "Veelgestelde
//   vraag", a "Relevante vervolgstap" CTA, and a cited source with a
//   retrieval date.
// - Real Shopify product images are added later by a human/editor, not
//   fabricated here.
import { query } from "../db";
import { logSync } from "../logging";
import { buildContentTextProvider } from "./textProviders/factory";

interface ContentPlanRow {
  id: number;
  plan_date: string;
  title: string;
  briefing: string;
  image_instruction: string | null;
}

interface GeneratedArticle {
  handle: string;
  seoTitle: string;
  metaDescription: string;
  htmlContent: string;
  summary: string;
  faq: { question: string; answer: string }[];
  sources: { title: string; url: string; retrieved: string }[];
  socialText: string;
  tags: string;
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function buildPrompt(plan: ContentPlanRow, todayIso: string): string {
  return `Je schrijft een Nederlandstalig kennisbank-artikel voor iSelectStore, een Nederlandse winkel in premium pre-owned Apple-producten (iPhone, iPad, Mac, Apple Watch).

Onderwerp van vandaag: "${plan.title}"
Redactionele briefing: ${plan.briefing}

STRIKTE REGELS (niet onderhandelbaar):
- Schrijf in het Nederlands, in de je-vorm, zonder emoji.
- Verzin GEEN feiten, reviews, tests, prijzen, garanties of cijfers die je niet zeker weet. Blijf bij algemeen bekende, verifieerbare Apple-productkennis.
- Gebruik GEEN merknamen van concurrenten en claim niets dat niet te onderbouwen is.
- Structuur van het artikel (in deze volgorde):
  1. Een alinea die begint met "Kort antwoord:" en direct de hoofdvraag beantwoordt.
  2. Een sectie "<h2>Waar moet je op letten?</h2>" met een opsomming (<ul><li>) van concrete, praktische punten.
  3. Een sectie "<h2>Veelgestelde vraag</h2>" met één duidelijke vraag-antwoordalinea.
  4. Een "<blockquote>" met een alinea die begint met "<strong>Relevante vervolgstap:</strong>" en verwijst naar het aanbod of een kennisbankpagina van iSelectStore (generiek, geen verzonnen productnamen of prijzen).
  5. Een laatste alinea "<p><em>Bron: ...</em></p>" die een aannemelijke, algemene Apple Support-bron noemt (bijv. "Apple Support — [onderwerp] (support.apple.com)") met de tekst "geraadpleegd op ${todayIso}".
- Gebruik alleen HTML-tags <p>, <h2>, <ul>, <li>, <strong>, <em>, <blockquote> — geen andere opmaak, geen inline styles, geen scripts.

Antwoord ALLEEN met geldige JSON in exact deze vorm, geen andere tekst:
{
  "handle": "<url-vriendelijke-slug-in-het-nederlands>",
  "seoTitle": "<titel, max 60 tekens, eindigend op '| iSelectStore'>",
  "metaDescription": "<meta-omschrijving, max 160 tekens>",
  "htmlContent": "<volledige artikel-HTML zoals hierboven beschreven>",
  "summary": "<1-2 zinnen samenvatting zonder HTML>",
  "faq": [{"question": "<de veelgestelde vraag>", "answer": "<kort antwoord zonder HTML>"}],
  "sources": [{"title": "<bronbeschrijving>", "url": "https://support.apple.com/nl-nl", "retrieved": "${todayIso}"}],
  "socialText": "<één korte, prikkelende zin voor social media, geen emoji>",
  "tags": "kennisbank,<2-3 relevante losse tags gescheiden door komma's>"
}`;
}

function parseResponse(raw: string): GeneratedArticle {
  let jsonText = raw.trim();
  const fenced = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) jsonText = fenced[1].trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("AI-respons is geen geldige JSON.");
  }
  const obj = parsed as Partial<GeneratedArticle>;
  if (!obj.htmlContent || !obj.seoTitle || !obj.handle) {
    throw new Error("AI-respons mist verplichte velden (handle/seoTitle/htmlContent).");
  }
  return {
    handle: slugify(obj.handle),
    seoTitle: obj.seoTitle,
    metaDescription: obj.metaDescription || "",
    htmlContent: obj.htmlContent,
    summary: obj.summary || "",
    faq: Array.isArray(obj.faq) ? obj.faq : [],
    sources: Array.isArray(obj.sources) ? obj.sources : [],
    socialText: obj.socialText || "",
    tags: obj.tags || "kennisbank",
  };
}

/**
 * Generates a draft for one content_plan day and stores it as a new
 * article_draft version. Never touches Shopify. Returns the new draft id.
 */
export async function generateArticleDraft(contentPlanId: number): Promise<{ draftId: number; version: number }> {
  const rows = await query<ContentPlanRow>(
    `SELECT id, plan_date, title, briefing, image_instruction FROM content_plan WHERE id = $1`,
    [contentPlanId]
  );
  const plan = rows[0];
  if (!plan) throw new Error(`content_plan_id ${contentPlanId} niet gevonden.`);

  const todayIso = new Date().toISOString().slice(0, 10);
  const provider = buildContentTextProvider();

  let article: GeneratedArticle;
  try {
    const raw = await provider.generate(buildPrompt(plan, todayIso));
    article = parseResponse(raw);
  } catch (err) {
    await logSync({
      action: "content_generate_failed",
      message: `plan=${contentPlanId} error=${err instanceof Error ? err.message : String(err)}`,
    }).catch(() => {});
    throw err;
  }

  const existing = await query<{ version: number }>(
    `SELECT COALESCE(MAX(version), 0) AS version FROM article_draft WHERE content_plan_id = $1`,
    [contentPlanId]
  );
  const nextVersion = (existing[0]?.version || 0) + 1;

  const result = await query<{ id: number }>(
    `INSERT INTO article_draft (content_plan_id, version, handle, seo_title, meta_description, html_content, summary, faq, sources, social_text, tags, ai_provider)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      contentPlanId,
      nextVersion,
      article.handle,
      article.seoTitle,
      article.metaDescription,
      article.htmlContent,
      article.summary,
      JSON.stringify(article.faq),
      JSON.stringify(article.sources),
      article.socialText,
      article.tags,
      process.env.CONTENT_AI_PROVIDER || process.env.AI_PROVIDER || "gemini",
    ]
  );
  await query(`UPDATE content_plan SET status = 'review', updated_at = now() WHERE id = $1`, [contentPlanId]);
  await logSync({ action: "content_generated", message: `plan=${contentPlanId} draft=${result[0].id} version=${nextVersion}` }).catch(() => {});

  return { draftId: result[0].id, version: nextVersion };
}
