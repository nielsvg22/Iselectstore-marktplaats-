import { NextRequest, NextResponse } from "next/server";
import { authenticateExtensionRequest } from "@/lib/auth/extensionRequest";
import { handleExtensionOptions } from "@/lib/http/extensionCors";
import { listSandboxTests, runSandboxTest, recheckSandboxTestRegistration } from "@/lib/postnl/sandboxTest";
import { postnlSandboxTestLabelPath } from "@/lib/postnl/labelLink";
import { getPostnlSettings } from "@/lib/postnl/settingsService";

export const dynamic = "force-dynamic";
export const OPTIONS = handleExtensionOptions;

function checkAccess(request: NextRequest) {
  const auth = authenticateExtensionRequest(request);
  if (!auth.ok) return { ok: false as const, response: auth.response };
  const headers = { ...auth.headers, "Cache-Control": "private, no-store" };
  const shop = process.env.SHOPIFY_STORE_DOMAIN;
  const orderId = request.nextUrl.searchParams.get("id") || "";
  if (!shop || !auth.claims.sub || new URL(auth.claims.dest).host !== shop) {
    return { ok: false as const, response: NextResponse.json({ error: "Geen toegang tot deze winkel." }, { status: 403, headers }) };
  }
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(orderId)) {
    return { ok: false as const, response: NextResponse.json({ error: "Ongeldige bestelling." }, { status: 400, headers }) };
  }
  return { ok: true as const, shop, orderId, headers };
}

function withLabelPaths(shop: string, test: Awaited<ReturnType<typeof listSandboxTests>>[number]) {
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const hasLabel = test.status === "preview" && !test.verificationBlocked;
  return {
    ...test,
    label_path: hasLabel && secret ? postnlSandboxTestLabelPath(shop, test.id, secret, "label") : null,
    preview_path: hasLabel && secret ? postnlSandboxTestLabelPath(shop, test.id, secret, "preview") : null,
  };
}

export async function GET(request: NextRequest) {
  const access = checkAccess(request);
  if (!access.ok) return access.response;
  const { shop, orderId, headers } = access;
  const settings = await getPostnlSettings();
  if (!settings.testMode) {
    return NextResponse.json({ tests: [], testModeActive: false }, { headers });
  }
  const tests = await listSandboxTests(shop, orderId);
  return NextResponse.json({ tests: tests.map(t => withLabelPaths(shop, t)), testModeActive: true }, { headers });
}

export async function POST(request: NextRequest) {
  const access = checkAccess(request);
  if (!access.ok) return access.response;
  const { shop, orderId, headers } = access;

  let body: { simulatedValueCents?: unknown; orderName?: unknown; testId?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige request body." }, { status: 400, headers });
  }

  if (request.nextUrl.searchParams.get("action") === "verify") {
    const testId = Number(body.testId);
    if (!Number.isSafeInteger(testId)) {
      return NextResponse.json({ error: "Ongeldig testId." }, { status: 400, headers });
    }
    const test = await recheckSandboxTestRegistration(testId);
    if (!test) return NextResponse.json({ error: "Sandboxtest niet gevonden." }, { status: 404, headers });
    return NextResponse.json({ test: withLabelPaths(shop, test) }, { headers });
  }

  const simulatedValueCents = Number(body.simulatedValueCents);
  if (!Number.isSafeInteger(simulatedValueCents) || simulatedValueCents <= 0 || simulatedValueCents > 10_000_00) {
    return NextResponse.json({ error: "Vul een geldige gesimuleerde productwaarde in (max €10.000)." }, { status: 400, headers });
  }
  const orderName = typeof body.orderName === "string" ? body.orderName.slice(0, 50) : undefined;

  try {
    const test = await runSandboxTest(shop, orderId, orderName, simulatedValueCents);
    return NextResponse.json({ test: withLabelPaths(shop, test) }, { headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : "De sandboxtest kon niet worden uitgevoerd.";
    // 403 specifically for the production-mode gate, so the extension can
    // tell "misconfigured" apart from "this is simply not allowed right now".
    const status = message.includes("alleen beschikbaar in testmodus") ? 403 : 500;
    console.error("[postnl-sandbox-test]", message);
    return NextResponse.json({ error: message }, { status, headers });
  }
}
