// Composites a branded 1200x630 cover image for a kennisbank article: either
// a real Shopify product photo (preferred) with the real iSelectStore logo
// and the article title overlaid, or — when no matching product photo
// exists — an approved plain branded template with the same logo/title
// treatment. Never a stock/royalty-free photo. Uses @napi-rs/canvas, same
// approach as lib/watermark/overlay.ts and lib/soldImage/overlay.ts.
import fs from "fs";
import path from "path";
import { GlobalFonts, createCanvas, loadImage, Image } from "@napi-rs/canvas";

const FONT_FAMILY = "ContentEngineCover";
let fontRegistered = false;

function ensureFontRegistered() {
  if (fontRegistered) return;
  const fontBuffer = fs.readFileSync(path.join(process.cwd(), "lib", "watermark", "assets", "brand-poppins-600-latin.woff2"));
  GlobalFonts.register(fontBuffer, FONT_FAMILY);
  fontRegistered = true;
}

const LOGO_PATH = path.join(process.cwd(), "lib", "pdf", "assets", "iselectstore-logo-white.png");

const WIDTH = 1200;
const HEIGHT = 630;
const BRAND_NAVY = "#0f1a2b";
const BRAND_CORAL = "#fa858c";

function wrapText(ctx: import("@napi-rs/canvas").SKRSContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function drawBackground(ctx: import("@napi-rs/canvas").SKRSContext2D, productImageUrl: string | null) {
  if (productImageUrl) {
    try {
      const res = await fetch(productImageUrl);
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        const img: Image = await loadImage(buf);
        // Cover-fit crop, centered.
        const scale = Math.max(WIDTH / img.width, HEIGHT / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(img, (WIDTH - drawW) / 2, (HEIGHT - drawH) / 2, drawW, drawH);
        // Dark gradient for text legibility.
        const gradient = ctx.createLinearGradient(0, HEIGHT * 0.35, 0, HEIGHT);
        gradient.addColorStop(0, "rgba(15, 26, 43, 0)");
        gradient.addColorStop(1, "rgba(15, 26, 43, 0.88)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        return;
      }
    } catch {
      // fall through to the plain template below
    }
  }
  // Approved plain branded template fallback (no product photo available).
  const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, BRAND_NAVY);
  gradient.addColorStop(1, "#1c2d47");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

/**
 * Builds a branded cover image for one article.
 * @param productImageUrl A real Shopify product image URL, or null to use the plain branded template.
 * @param title The article title to overlay.
 */
export async function generateCoverImage(productImageUrl: string | null, title: string): Promise<Buffer> {
  ensureFontRegistered();

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");

  await drawBackground(ctx, productImageUrl);

  // Title, bottom-left, wrapped.
  ctx.fillStyle = "#ffffff";
  ctx.font = `600 54px "${FONT_FAMILY}"`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const maxTextWidth = WIDTH - 2 * 64;
  const lines = wrapText(ctx, title, maxTextWidth).slice(0, 3);
  const lineHeight = 64;
  const startY = HEIGHT - 72 - (lines.length - 1) * lineHeight;
  lines.forEach((line, i) => ctx.fillText(line, 64, startY + i * lineHeight));

  // Thin coral accent rule above the title.
  ctx.fillStyle = BRAND_CORAL;
  ctx.fillRect(64, startY - lineHeight - 24, 72, 6);

  // Real logo, top-left.
  try {
    const logo = await loadImage(fs.readFileSync(LOGO_PATH));
    const logoHeight = 48;
    const logoWidth = (logo.width / logo.height) * logoHeight;
    ctx.drawImage(logo, 64, 48, logoWidth, logoHeight);
  } catch {
    // Logo is optional cosmetically; never fail cover generation over it.
  }

  return canvas.toBuffer("image/png");
}
