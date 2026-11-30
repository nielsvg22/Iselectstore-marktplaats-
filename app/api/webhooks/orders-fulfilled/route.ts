// Shopify webhook: orders/fulfilled. Fires once an order is actually
// shipped — asking for a review before the customer has received the
// phone would be premature, so this (not orders/create) is the trigger.
// Schedules a WebwinkelKeur review invitation via lib/webwinkelkeur/
// inviteService.ts, which itself sets the wait period (WebwinkelKeur sends
// the e-mail, not this app) and is idempotent per order on WebwinkelKeur's
// side — safe if Shopify redelivers the same fulfillment event.
import { NextRequest, NextResponse } from "next/server";
import { verifyShopifyWebhookHmac } from "@/lib/soldImage/webhookAuth";
import { sendReviewInvitation } from "@/lib/webwinkelkeur/inviteService";
import { logSync } from "@/lib/logging";

export const dynamic = "force-dynamic";

interface ShopifyOrderWebhookPayload {
  email?: string;
  contact_email?: string;
  order_number?: number;
  name?: string;
  total_price?: string;
  customer?: { first_name?: string; last_name?: string };
}

export async function POST(req: NextRequest) {
  const secret = process.env.SHOPIFY_CLIENT_SECRET || process.env.SHOPIFY_APP_CLIENT_SECRET;
  const rawBody = await req.text();

  if (!secret || !verifyShopifyWebhookHmac(rawBody, req.headers.get("x-shopify-hmac-sha256"), secret)) {
    return NextResponse.json({ error: "Ongeldige webhook-handtekening." }, { status: 401 });
  }

  let payload: ShopifyOrderWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Ongeldige payload." }, { status: 400 });
  }

  const email = payload.email || payload.contact_email || "";
  const orderNumber = payload.name || (payload.order_number ? `#${payload.order_number}` : "");
  const customerName = [payload.customer?.first_name, payload.customer?.last_name].filter(Boolean).join(" ") || undefined;

  if (!email || !orderNumber) {
    await logSync({ action: "webwinkelkeur_invite_skipped", message: `Webhook zonder e-mail/ordernummer (order=${orderNumber || "?"}).` }).catch(() => {});
    return NextResponse.json({ ok: true });
  }

  // Never let a WebwinkelKeur hiccup fail the webhook response.
  await sendReviewInvitation({
    email,
    orderNumber,
    customerName,
    orderTotal: payload.total_price,
    products: [],
  }).catch(() => {});

  return NextResponse.json({ ok: true });
}
