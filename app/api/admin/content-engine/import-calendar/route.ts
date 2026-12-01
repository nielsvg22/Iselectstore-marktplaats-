// Admin-only: imports the 365-day content calendar into content_plan.
// Reads data/content-calendar-365.json by default (checked into the repo),
// or accepts a JSON array in the request body to re-import/update.
import { NextRequest, NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";
import { checkAdminPassword } from "@/lib/adminAuth";
import { importContentCalendar } from "@/lib/contentEngine/calendarImport";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  let entries: unknown[];
  try {
    const body = await req.text();
    entries = body ? JSON.parse(body) : null;
  } catch {
    return NextResponse.json({ error: "Ongeldige JSON-body." }, { status: 400 });
  }

  if (!Array.isArray(entries) || entries.length === 0) {
    try {
      const filePath = path.join(process.cwd(), "data", "content-calendar-365.json");
      const raw = await readFile(filePath, "utf-8");
      entries = JSON.parse(raw);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return NextResponse.json({ error: `Geen kalender meegegeven en data/content-calendar-365.json kon niet worden gelezen: ${message}` }, { status: 400 });
    }
  }

  if (!Array.isArray(entries)) {
    return NextResponse.json({ error: "Kalender moet een JSON-array zijn." }, { status: 400 });
  }

  const result = await importContentCalendar(entries);
  return NextResponse.json({ ok: true, ...result });
}
