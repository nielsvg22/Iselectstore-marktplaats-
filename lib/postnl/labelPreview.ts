import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const execFileAsync = promisify(execFile);

/**
 * Rasterizes page 1 of a PostNL label PDF to a PNG so it can be shown
 * inline via <s-image> in the Shopify Admin UI Extension sandbox, which
 * can't embed a PDF viewer — same reasoning as the invoice feature's
 * preview, but using poppler's pdftoppm (already installed) instead of
 * capturing a canvas at build time, since this PDF comes from PostNL
 * ready-made rather than being built by this app.
 */
export async function rasterizeLabelPreview(pdf: Buffer): Promise<Buffer | null> {
  const dir = await mkdtemp(join(tmpdir(), "postnl-label-"));
  try {
    const pdfPath = join(dir, "label.pdf");
    const pngBase = join(dir, "label");
    await writeFile(pdfPath, pdf);
    await execFileAsync("pdftoppm", ["-png", "-r", "200", "-singlefile", pdfPath, pngBase]);
    return await readFile(`${pngBase}.png`);
  } catch (err) {
    console.error("[postnl-label-preview]", err instanceof Error ? err.message : err);
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
