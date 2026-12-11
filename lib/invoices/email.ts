// Branded invoice e-mail — matches the PDF's own look (navy/coral, Poppins)
// instead of the plain one-line HTML it replaced.

const navy = "#1f3049";
const coral = "#f9858b";
const muted = "#6b7280";
const line = "#e7e9ec";
const soft = "#f7f7f7";

export function buildInvoiceEmail(params: {
  logoUrl: string;
  invoiceNumber: string;
  orderName: string;
  customerName?: string;
}): { html: string; text: string } {
  const { logoUrl, invoiceNumber, orderName, customerName } = params;
  const greeting = customerName ? `Hoi ${customerName},` : "Hoi,";

  const html = `
  <div style="background:${soft};padding:32px 16px;font-family:'Poppins',Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${line};">
      <tr>
        <td style="padding:28px 32px 0;">
          <img src="${logoUrl}" alt="iSelectStore" width="160" style="display:block;height:auto;" />
        </td>
      </tr>
      <tr>
        <td style="padding:24px 32px 8px;">
          <p style="margin:0 0 6px;font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${coral};">Factuur ${invoiceNumber}</p>
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.35;color:${navy};">Bedankt voor je bestelling!</h1>
          <p style="margin:0 0 4px;font-size:15px;line-height:1.7;color:#25292d;">${greeting}</p>
          <p style="margin:0;font-size:15px;line-height:1.7;color:#25292d;">
            Bedankt voor je bestelling ${orderName} bij iSelectStore. De factuur staat als pdf-bijlage bij deze e-mail.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:8px 32px 28px;">
          <hr style="border:0;border-top:1px solid ${line};margin:0 0 18px;" />
          <p style="margin:0;font-size:12px;color:${muted};line-height:1.6;">
            Heb je vragen over deze bestelling of factuur? Beantwoord gewoon deze e-mail, we helpen je graag verder.
          </p>
        </td>
      </tr>
    </table>
  </div>`;

  const text = [
    "iSelectStore",
    "",
    `Factuur ${invoiceNumber}`,
    "",
    greeting,
    `Bedankt voor je bestelling ${orderName} bij iSelectStore. De factuur staat als pdf-bijlage bij deze e-mail.`,
    "",
    "Heb je vragen over deze bestelling of factuur? Beantwoord gewoon deze e-mail, we helpen je graag verder.",
  ].join("\n");

  return { html, text };
}
