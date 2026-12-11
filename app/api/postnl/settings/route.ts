import { NextRequest, NextResponse } from "next/server";
import { getPostnlSettings, updatePostnlSettings } from "@/lib/postnl/settingsService";

export const dynamic = "force-dynamic";

function keyStatus() {
  return {
    sandboxKeyConfigured: Boolean(process.env.POSTNL_SANDBOX_API_KEY),
    productionKeyConfigured: Boolean(process.env.POSTNL_API_KEY),
    productionRightsConfirmed: process.env.POSTNL_PRODUCTION_RIGHTS_CONFIRMED === "true",
  };
}

export async function GET() {
  const settings = await getPostnlSettings();
  return NextResponse.json({ settings, ...keyStatus() });
}

export async function POST(req: NextRequest) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige request body." }, { status: 400 });
  }

  // Never accept anything resembling an API key through this form — those
  // are server-side environment variables only (see lib/postnl/client.ts),
  // never stored in the database or echoed back to the browser.
  delete body.apiKey;
  delete body.sandboxApiKey;

  if (body.labelFormat && !["A6", "A5", "A4"].includes(body.labelFormat)) {
    return NextResponse.json({ error: "Ongeldig labelformaat." }, { status: 400 });
  }
  for (const field of ["insuranceStepCents", "insuranceMaxCents", "deliveryCodeMinValueCents"]) {
    if (field in body && (!Number.isSafeInteger(body[field]) || body[field] < 0)) {
      return NextResponse.json({ error: `Ongeldige waarde voor ${field}.` }, { status: 400 });
    }
  }

  const settings = await updatePostnlSettings(body);
  return NextResponse.json({ settings, ...keyStatus() });
}
