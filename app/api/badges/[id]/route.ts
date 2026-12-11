import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { deleteBadgePreset } from "@/lib/badges/presetsService";

export const dynamic = "force-dynamic";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  const { id } = await params;
  await deleteBadgePreset(Number(id));
  return NextResponse.json({ ok: true });
}
