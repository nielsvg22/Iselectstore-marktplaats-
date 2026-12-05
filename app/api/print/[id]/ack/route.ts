import { NextRequest, NextResponse } from "next/server";
import { checkPrintAgentToken } from "@/lib/printJobs/agentAuth";
import { markPrintJobOpened, markPrintJobError } from "@/lib/printJobs/queue";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authError = checkPrintAgentToken(req);
  if (authError) return authError;

  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  if (body?.error) {
    await markPrintJobError(Number(id), String(body.error));
  } else {
    await markPrintJobOpened(Number(id));
  }

  return NextResponse.json({ ok: true });
}
