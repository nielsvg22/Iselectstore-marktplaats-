// Sends a review-invitation request to WebwinkelKeur's own invitations API
// (docs.webwinkelkeur.nl/api/invitations/add/) — WebwinkelKeur itself holds
// the delay and actually sends the review e-mail; this only ever schedules
// that one call per order. Same WEBWINKELKEUR_SHOP_ID/WEBWINKELKEUR_API_KEY
// as lib/webwinkelkeur/sync.ts's rating pull (one WebwinkelKeur account).
import { logSync } from "../logging";

export interface ReviewInviteOrder {
  email: string;
  orderNumber: string;
  customerName?: string;
  orderTotal?: string;
  products: { id: string; name: string; url: string; imageUrl?: string }[];
}

const REVIEW_INVITE_DELAY_DAYS = 7;

export async function sendReviewInvitation(order: ReviewInviteOrder): Promise<{ ok: boolean }> {
  const shopId = process.env.WEBWINKELKEUR_SHOP_ID;
  const apiKey = process.env.WEBWINKELKEUR_API_KEY;
  if (!shopId || !apiKey) {
    await logSync({ action: "webwinkelkeur_invite_error", message: "WEBWINKELKEUR_SHOP_ID / WEBWINKELKEUR_API_KEY ontbreken." }).catch(() => {});
    return { ok: false };
  }
  if (!order.email) {
    await logSync({ action: "webwinkelkeur_invite_skipped", message: `order ${order.orderNumber}: geen e-mailadres.` }).catch(() => {});
    return { ok: false };
  }

  try {
    const res = await fetch(
      `https://dashboard.webwinkelkeur.nl/api/1.0/invitations.json?id=${encodeURIComponent(shopId)}&code=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: order.email,
          order: order.orderNumber,
          language: "nl",
          delay: REVIEW_INVITE_DELAY_DAYS,
          customer_name: order.customerName,
          order_total: order.orderTotal,
          order_data: { products: order.products },
          client: "iSelectStore-Beheer",
        }),
      }
    );
    const json = await res.json().catch(() => ({}));
    // "Invitation already sent for this order" is WebwinkelKeur's own
    // idempotency guard (same email+order never invited twice) — a repeat
    // webhook delivery for the same fulfillment hitting this is expected,
    // not an error worth alerting on.
    const alreadySent = typeof json?.message === "string" && json.message.toLowerCase().includes("already sent");
    if (!res.ok || (json?.status && json.status !== "success" && !alreadySent)) {
      throw new Error(`WebwinkelKeur invitations API-fout: ${JSON.stringify(json)}`);
    }

    await logSync({
      action: "webwinkelkeur_invite",
      message: alreadySent
        ? `order ${order.orderNumber}: al eerder uitgenodigd.`
        : `order ${order.orderNumber} (${order.email}) ingepland, delay=${REVIEW_INVITE_DELAY_DAYS}d.`,
    });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logSync({ action: "webwinkelkeur_invite_error", message: `order ${order.orderNumber}: ${message}` }).catch(() => {});
    return { ok: false };
  }
}
