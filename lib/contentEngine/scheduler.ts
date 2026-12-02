// Daily content-engine run. Per explicit owner approval (2026-12-01),
// automation_enabled=true means this pipeline now goes all the way to
// LIVE on Shopify without a per-article human approval step: generate ->
// push to Shopify as a concept -> publish, for each content_plan day that
// is due. If automation_enabled is ever set back to false, this stops
// after creating the Shopify concept and leaves the article unpublished
// for manual review, same as the original design.
//
// A lock row in content_engine_settings prevents two overlapping runs
// (e.g. a manual trigger firing while the daily cron is still running).
import { query } from "../db";
import { logSync } from "../logging";
import { generateArticleDraft } from "./articleGenerator";
import { createConceptArticle, publishApprovedArticle } from "./publishService";

const LOCK_KEY = "running_since";
const LOCK_STALE_AFTER_MINUTES = 30;
const MAX_ARTICLES_PER_RUN = 3;

interface DuePlanRow {
  id: number;
  plan_date: string;
  title: string;
  status: "planned" | "review";
}

async function acquireLock(): Promise<boolean> {
  const rows = await query<{ key: string }>(
    `INSERT INTO content_engine_settings (key, value, updated_at)
     VALUES ($1, now()::text, now())
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_at = now()
       WHERE content_engine_settings.value::timestamptz < now() - interval '${LOCK_STALE_AFTER_MINUTES} minutes'
     RETURNING key`,
    [LOCK_KEY]
  );
  return rows.length > 0;
}

async function releaseLock(): Promise<void> {
  await query(`DELETE FROM content_engine_settings WHERE key = $1`, [LOCK_KEY]).catch(() => {});
}

async function isAutomationEnabled(): Promise<boolean> {
  const rows = await query<{ value: string }>(`SELECT value FROM content_engine_settings WHERE key = 'automation_enabled'`);
  return rows[0]?.value === "true";
}

export interface SchedulerRunResult {
  skipped?: string;
  automationEnabled: boolean;
  processed: { contentPlanId: number; title: string; published: boolean }[];
  errors: { contentPlanId: number; title: string; message: string }[];
}

export async function runDailyContentEngine(): Promise<SchedulerRunResult> {
  const automationEnabled = await isAutomationEnabled();

  const gotLock = await acquireLock();
  if (!gotLock) {
    return { skipped: "already_running", automationEnabled, processed: [], errors: [] };
  }

  const result: SchedulerRunResult = { automationEnabled, processed: [], errors: [] };

  try {
    // 'review' rows are catch-up cases: a concept was created on Shopify
    // (createConceptArticle already ran) but the article never went live —
    // e.g. it was generated just before automation_enabled was flipped on.
    // Pick those up too so nothing is stuck in concept forever once
    // automation is on; a 'planned' row still goes through the full
    // generate -> concept -> publish pipeline.
    const due = await query<DuePlanRow>(
      `SELECT id, plan_date, title, status FROM content_plan
       WHERE status IN ('planned', 'review') AND plan_date <= (now() AT TIME ZONE 'Europe/Amsterdam')::date
       ORDER BY plan_date ASC
       LIMIT $1`,
      [MAX_ARTICLES_PER_RUN]
    );

    for (const plan of due) {
      try {
        if (plan.status === "planned") {
          await generateArticleDraft(plan.id);
          await createConceptArticle(plan.id);
        }
        const published = automationEnabled && (plan.status === "planned" || plan.status === "review");
        if (published) {
          await publishApprovedArticle(plan.id);
        }
        result.processed.push({ contentPlanId: plan.id, title: plan.title, published });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        result.errors.push({ contentPlanId: plan.id, title: plan.title, message });
        await logSync({ action: "content_scheduler_item_failed", message: `plan=${plan.id} error=${message}` }).catch(() => {});
      }
    }

    await logSync({
      action: "content_scheduler_run",
      message: `automation=${automationEnabled} due=${due.length} published=${result.processed.filter((p) => p.published).length} errors=${result.errors.length}`,
    }).catch(() => {});
  } finally {
    await releaseLock();
  }

  return result;
}
