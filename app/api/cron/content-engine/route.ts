// Daily content-engine cron entrypoint. Called by the Coolify scheduled
// task "content-engine-daily" (05:00 UTC = 06:00 Europe/Amsterdam winter
// time) with the CRON_SECRET bearer token — same auth convention as the
// other /api/cron/* routes in this repo.
import { NextRequest, NextResponse } from "next/server";
import { runDailyContentEngine } from "@/lib/contentEngine/scheduler";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization") || "";
  const expected = process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : "";
  if (expected && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runDailyContentEngine();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return POST(req);
}
