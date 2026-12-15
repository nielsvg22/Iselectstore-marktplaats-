// De Brother TD401-labelprinter gebruikt een raw ZPL/TSPL-driver zonder
// CUPS-orientatie-optie (bevestigd via `lpoptions -p Labelprinter_TD401 -l`),
// dus de rotatie kan niet via een `lp -o ...`-vlag. In plaats daarvan zetten
// we de /Rotate-paginaflag in de PDF zelf — PDF-viewers en -printers tonen
// 'm dan automatisch goed, zonder dat iemand een macOS-voorinstelling
// ("Verzendlabels 2") hoeft te kiezen.
import { PDFDocument, degrees } from "pdf-lib";

export async function rotatePdfPages(pdfBytes: Buffer, rotationDegrees: 90 | 180 | 270): Promise<Buffer> {
  const pdf = await PDFDocument.load(pdfBytes);
  for (const page of pdf.getPages()) {
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + rotationDegrees) % 360));
  }
  return Buffer.from(await pdf.save());
}
