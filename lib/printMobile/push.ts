import webpush from "web-push";
import { query } from "../db";

export interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
}

function configureWebPush() {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:info@iselectstore.nl";
  if (!publicKey || !privateKey) {
    throw new Error("VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY zijn niet geconfigureerd.");
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

export async function saveSubscription(endpoint: string, p256dh: string, auth: string): Promise<void> {
  await query(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES ($1, $2, $3)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`,
    [endpoint, p256dh, auth]
  );
}

/**
 * Sends the same notification to every stored subscription. A 404/410
 * response means the subscription is gone (uninstalled, permission
 * revoked) — those rows are deleted rather than retried forever.
 */
export async function notifyAllSubscriptions(payload: { title: string; body: string; invoiceUrl?: string; labelUrl?: string }): Promise<void> {
  configureWebPush();
  const subs = await query<PushSubscriptionRow>(`SELECT endpoint, p256dh, auth FROM push_subscriptions`);
  const body = JSON.stringify(payload);

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          body
        );
      } catch (err) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [sub.endpoint]);
        }
      }
    })
  );
}
