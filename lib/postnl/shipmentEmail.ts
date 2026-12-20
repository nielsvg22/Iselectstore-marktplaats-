// Our OWN proof-of-shipment e-mail to the PostNL account holder (Twan),
// sent right after a real, confirmed shipment — NOT something PostNL's API
// itself sends. PostNL's documented Labelling API gives no indication that
// the Customer.Email field triggers any automatic e-mail (confirmed by
// reading their public API docs), so that assumption, baked into an older
// comment in client.ts, was never actually verified and appears to be
// wrong. This builds the email ourselves instead of depending on PostNL's
// undocumented behavior.

const navy = "#1f3049";
const coral = "#f9858b";
const muted = "#6b7280";
const line = "#e7e9ec";
const soft = "#f7f7f7";

export function buildShipmentProofEmail(params: {
  orderName: string;
  barcode: string;
  trackingUrl: string;
  productCode: string;
}): { html: string; text: string } {
  const { orderName, barcode, trackingUrl, productCode } = params;

  const html = `
  <div style="background:${soft};padding:32px 16px;font-family:'Poppins',Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${line};">
      <tr>
        <td style="padding:28px 32px 0;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${coral};">PostNL verzendbewijs</p>
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${navy};">Zending aangemeld — ${orderName}</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:0 32px 8px;">
          <p style="margin:0 0 4px;font-size:15px;line-height:1.7;color:#25292d;">Barcode: <b>${barcode}</b></p>
          <p style="margin:0 0 4px;font-size:15px;line-height:1.7;color:#25292d;">Productcode: ${productCode}</p>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#25292d;">
            Track &amp; trace: <a href="${trackingUrl}" style="color:${coral};">${trackingUrl}</a>
          </p>
          <p style="margin:0;font-size:15px;line-height:1.7;color:#25292d;">Het verzendlabel zit als pdf-bijlage bij deze e-mail.</p>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 32px 28px;">
          <hr style="border:0;border-top:1px solid ${line};margin:0 0 18px;" />
          <p style="margin:0;font-size:12px;color:${muted};line-height:1.6;">Automatisch verstuurd door iSelectStore na het aanmelden van een PostNL-zending.</p>
        </td>
      </tr>
    </table>
  </div>`;

  const text = [
    "PostNL verzendbewijs",
    "",
    `Zending aangemeld — ${orderName}`,
    "",
    `Barcode: ${barcode}`,
    `Productcode: ${productCode}`,
    `Track & trace: ${trackingUrl}`,
    "",
    "Het verzendlabel zit als pdf-bijlage bij deze e-mail.",
  ].join("\n");

  return { html, text };
}
