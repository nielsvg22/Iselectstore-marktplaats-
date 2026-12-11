import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { listBadgePresets, createBadgePreset } from "@/lib/badges/presetsService";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const presets = await listBadgePresets();
  return NextResponse.json({ presets });
}

export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const body = await req.json().catch(() => ({}));
  const label = typeof body.label === "string" ? body.label : "";
  if (!label.trim()) {
    return NextResponse.json({ error: "Badge-tekst mag niet leeg zijn." }, { status: 400 });
  }

  const preset = await createBadgePreset(label);
  return NextResponse.json({ preset });
}
