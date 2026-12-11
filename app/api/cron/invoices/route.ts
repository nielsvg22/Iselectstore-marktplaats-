import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sendNextInvoice } from "@/lib/invoices/queue";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret || ""}`);
  if (!secret || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: "Ongeldige autorisatie." }, { status: 401 });
  }
  if (process.env.INVOICE_MODE !== "margin-only") return NextResponse.json({ enabled: false });
  try {
    return NextResponse.json({ sent: await sendNextInvoice() });
  } catch {
    return NextResponse.json({ error: "Factuurverzending wordt opnieuw geprobeerd." }, { status: 503 });
  }
}
