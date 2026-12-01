// Imports the 365-day content calendar (data/content-calendar-365.json,
// per the GEO Engine spec, chapter 12) into content_plan. Idempotent: an
// existing row for a date is left untouched unless the incoming title
// differs, since the calendar is a redactional plan that may be hand-edited
// after import — never a source of truth to silently overwrite from again.
import { query } from "../db";
import { logSync } from "../logging";

export interface CalendarEntry {
  date: string;
  title: string;
  briefing: string;
  image_instruction?: string;
  status?: string;
}

export interface ImportResult {
  inserted: number;
  skipped: number;
  errors: { date: string; message: string }[];
}

function isValidEntry(entry: unknown): entry is CalendarEntry {
  if (!entry || typeof entry !== "object") return false;
  const e = entry as Record<string, unknown>;
  return (
    typeof e.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(e.date) &&
    typeof e.title === "string" &&
    e.title.trim().length > 0 &&
    typeof e.briefing === "string" &&
    e.briefing.trim().length > 0
  );
}

export async function importContentCalendar(entries: unknown[]): Promise<ImportResult> {
  const result: ImportResult = { inserted: 0, skipped: 0, errors: [] };
  const seenDates = new Set<string>();

  for (const raw of entries) {
    if (!isValidEntry(raw)) {
      const date = (raw as { date?: string } | null)?.date || "?";
      result.errors.push({ date, message: "Ongeldige kalenderregel (date/title/briefing ontbreken)." });
      continue;
    }
    if (seenDates.has(raw.date)) {
      result.errors.push({ date: raw.date, message: "Dubbele datum binnen de kalender — overgeslagen." });
      continue;
    }
    seenDates.add(raw.date);

    try {
      const inserted = await query<{ id: number }>(
        `INSERT INTO content_plan (plan_date, title, briefing, image_instruction, status)
         VALUES ($1, $2, $3, $4, 'planned')
         ON CONFLICT (plan_date) DO NOTHING
         RETURNING id`,
        [raw.date, raw.title.trim(), raw.briefing.trim(), raw.image_instruction?.trim() || null]
      );
      if (inserted.length > 0) {
        result.inserted += 1;
      } else {
        result.skipped += 1;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push({ date: raw.date, message });
    }
  }

  await logSync({
    action: "content_calendar_import",
    message: `inserted=${result.inserted} skipped=${result.skipped} errors=${result.errors.length}`,
  }).catch(() => {});

  return result;
}
