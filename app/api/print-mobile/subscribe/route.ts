import { NextRequest, NextResponse } from "next/server";
import { printSessionCookie, validPrintToken } from "@/lib/printMobile/access";
import { checkAdminPassword } from "@/lib/adminAuth";
import { saveSubscription } from "@/lib/printMobile/push";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ publicKey: process.env.VAPID_PUBLIC_KEY ?? null });
}

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError && !validPrintToken(req.cookies.get(printSessionCookie)?.value, "session")) return authError;

  const body = await req.json().catch(() => ({}));
  const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
  const p256dh = typeof body.keys?.p256dh === "string" ? body.keys.p256dh : "";
  const auth = typeof body.keys?.auth === "string" ? body.keys.auth : "";
  if (!endpoint || !p256dh || !auth) {
    return NextResponse.json({ error: "Ongeldige push-subscription." }, { status: 400 });
  }

  await saveSubscription(endpoint, p256dh, auth);
  return NextResponse.json({ ok: true });
}
