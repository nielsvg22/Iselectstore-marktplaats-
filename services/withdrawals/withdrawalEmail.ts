import type { WithdrawalRequest } from "./withdrawalService";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const navy = "#1f3049";
const coralInk = "#ef6570";
const muted = "#6b7280";
const line = "#e7e9ec";
const soft = "#f7f7f7";

/** Direct ontvangstbevestiging aan de klant — verplicht onderdeel van een geldige herroepingsknop (WebwinkelKeur-eis). */
export function buildWithdrawalCustomerEmail(request: WithdrawalRequest): { subject: string; html: string; text: string } {
  const subject = `Je herroeping voor bestelling ${request.bestelnummer} is ontvangen`;

  const html = `
  <div style="background:${soft};padding:32px 16px;font-family:'Poppins',Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${line};">
      <tr>
        <td style="background:${navy};padding:20px 32px;">
          <img src="cid:iselectstore-logo" alt="iSelectStore" width="150" height="28" style="display:block;height:28px;width:auto;">
        </td>
      </tr>
      <tr>
        <td style="padding:32px 32px 8px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${coralInk};">Herroeping ontvangen</p>
          <h1 style="margin:0 0 16px;font-size:21px;line-height:1.35;color:${navy};">Bedankt, ${escapeHtml(request.naam)}!</h1>
          <p style="margin:0 0 20px;font-size:14.5px;line-height:1.6;color:${navy};">
            We hebben je verzoek om bestelling <b>${escapeHtml(request.bestelnummer)}</b> te herroepen in goede orde ontvangen. We nemen zo snel mogelijk, en uiterlijk binnen 14 dagen, contact met je op over de verdere afhandeling en terugbetaling.
          </p>
          ${
            request.reden
              ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${soft};border-radius:14px;border:1px solid ${line};">
            <tr>
              <td style="padding:16px 18px;">
                <p style="margin:0;font-size:12.5px;color:${muted};text-transform:uppercase;letter-spacing:.04em;">Opmerking</p>
                <p style="margin:4px 0 0;font-size:14px;color:${navy};">${escapeHtml(request.reden)}</p>
              </td>
            </tr>
          </table>`
              : ""
          }
        </td>
      </tr>
      <tr>
        <td style="padding:24px 32px 28px;">
          <hr style="border:0;border-top:1px solid ${line};margin:0 0 18px;" />
          <p style="font-size:12px;color:${muted};line-height:1.6;margin:0;">
            Vragen? Antwoord gerust op deze e-mail, of app ons via WhatsApp. iSelectStore &middot; Oude Apeldoornseweg 45-067, 7333 NR Apeldoorn.
          </p>
        </td>
      </tr>
    </table>
  </div>`;

  const text = [
    "iSelectStore",
    "",
    `Bedankt, ${request.naam}!`,
    "",
    `We hebben je verzoek om bestelling ${request.bestelnummer} te herroepen in goede orde ontvangen. We nemen zo snel mogelijk, en uiterlijk binnen 14 dagen, contact met je op over de verdere afhandeling en terugbetaling.`,
    request.reden ? `\nOpmerking: ${request.reden}` : "",
  ].join("\n");

  return { subject, html, text };
}

/** Interne melding naar de winkel zodat de herroeping daadwerkelijk wordt opgepakt — nooit het enige bewijs van ontvangst (de klant krijgt zijn eigen bevestiging). */
export function buildWithdrawalShopNotificationEmail(request: WithdrawalRequest): { subject: string; html: string; text: string } {
  const subject = `Nieuwe herroeping: bestelling ${request.bestelnummer}`;

  const html = `
  <div style="font-family:'Poppins',Arial,Helvetica,sans-serif;padding:16px;">
    <p style="margin:0 0 12px;font-size:15px;color:${navy};">Nieuwe herroepingsaanvraag:</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;color:${navy};">
      <tr><td style="padding:3px 12px 3px 0;color:${muted};">Naam</td><td>${escapeHtml(request.naam)}</td></tr>
      <tr><td style="padding:3px 12px 3px 0;color:${muted};">E-mail</td><td>${escapeHtml(request.email)}</td></tr>
      <tr><td style="padding:3px 12px 3px 0;color:${muted};">Bestelnummer</td><td>${escapeHtml(request.bestelnummer)}</td></tr>
      ${request.reden ? `<tr><td style="padding:3px 12px 3px 0;color:${muted};vertical-align:top;">Opmerking</td><td>${escapeHtml(request.reden)}</td></tr>` : ""}
    </table>
  </div>`;

  const text = [
    "Nieuwe herroepingsaanvraag:",
    `Naam: ${request.naam}`,
    `E-mail: ${request.email}`,
    `Bestelnummer: ${request.bestelnummer}`,
    request.reden ? `Opmerking: ${request.reden}` : "",
  ].join("\n");

  return { subject, html, text };
}
