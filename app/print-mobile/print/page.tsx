import { PrintDocumentClient } from "./PrintDocumentClient";

export const dynamic = "force-dynamic";

export const metadata = { title: "Printen" };

// A thin, single-document wrapper page: unlike a raw PDF URL (which opens
// the browser's own built-in PDF viewer — no page we control, so no way to
// script window.print() into it), this embeds the PDF in an iframe on a
// page we DO control, so it can auto-trigger the print dialog on load.
// Each push notification opens two of these (invoice + label) as separate
// tabs, matching Twan's two-printer setup.
export default function PrintDocumentPage() {
  return <PrintDocumentClient />;
}
