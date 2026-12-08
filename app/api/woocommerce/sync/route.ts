import { NextRequest, NextResponse } from "next/server";
import { checkAdminPassword } from "@/lib/adminAuth";
import { runWoocommerceSync } from "@/lib/woocommerce/sync";
import { getWoocommerceConfig } from "@/lib/woocommerce/config";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // can touch all ~300+ WooCommerce products on a first run

/** Manual trigger — same sync the scheduler (lib/woocommerce/scheduler.ts) runs automatically every WOOCOMMERCE_SYNC_INTERVAL_MINUTES. Lets this be tested/forced on demand without waiting for the timer. */
export async function POST(req: NextRequest) {
  const authError = checkAdminPassword(req);
  if (authError) return authError;

  if (!getWoocommerceConfig()) {
    return NextResponse.json({ error: "WooCommerce niet geconfigureerd — WOOCOMMERCE_CONSUMER_KEY/SECRET ontbreken." }, { status: 400 });
  }

  try {
    const stats = await runWoocommerceSync();
    return NextResponse.json({ stats });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
