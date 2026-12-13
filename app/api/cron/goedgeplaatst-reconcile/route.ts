import { NextRequest, NextResponse } from "next/server";
import { reconcileGoedgeplaatstListings } from "@/lib/goedgeplaatst/autoSync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET || process.env.ADMIN_PANEL_PASSWORD;
  if (cronSecret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const result = await reconcileGoedgeplaatstListings();
  return NextResponse.json(result);
}
