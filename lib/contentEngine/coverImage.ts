// Composites a branded 1200x630 cover image for a kennisbank article, in the
// style briefed from a competitor reference (phonesy.store/blogs/kennisbank):
// a clean, centered, typographic card — logo mark, thin divider, an uppercase
// category eyebrow, and a bold large title on a soft brand-tinted gradient.
// This same image is used both on the blog listing cards and as the article
// hero, so the two feel consistent. When a real Shopify product photo is
// available it's blended in very faintly as texture — never a prominent or
// stock/royalty-free photo. Uses @napi-rs/canvas, same approach as
// lib/watermark/overlay.ts and lib/soldImage/overlay.ts.
import fs from "fs";
import path from "path";
import { GlobalFonts, createCanvas, loadImage } from "@napi-rs/canvas";

const FONT_FAMILY = "ContentEngineCover";
let fontRegistered = false;

function ensureFontRegistered() {
  if (fontRegistered) return;
  const fontBuffer = fs.readFileSync(path.join(process.cwd(), "lib", "watermark", "assets", "brand-poppins-600-latin.woff2"));
  GlobalFonts.register(fontBuffer, FONT_FAMILY);
  fontRegistered = true;
}

const LOGO_PATH = path.join(process.cwd(), "lib", "pdf", "assets", "iselectstore-logo.png");

const WIDTH = 1200;
const HEIGHT = 630;
const BRAND_NAVY = "#1f3049";
const BRAND_CORAL = "#f9858b";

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

/** Shrinks the font size until the (wrapped) title fits within maxLines, so long titles never overflow or get cut off. */
function fitTitle(ctx: import("@napi-rs/canvas").SKRSContext2D, title: string, maxWidth: number, maxLines: number, startSize: number, minSize: number) {
  let size = startSize;
  let lines: string[];
  do {
    ctx.font = `700 ${size}px "${FONT_FAMILY}"`;
    lines = wrapText(ctx, title, maxWidth);
    if (lines.length <= maxLines) break;
    size -= 4;
  } while (size > minSize);
  return { size, lines: lines.slice(0, maxLines) };
}

async function drawFaintPhotoTexture(ctx: import("@napi-rs/canvas").SKRSContext2D, productImageUrl: string) {
  try {
    const res = await fetch(productImageUrl);
    if (!res.ok) return;
    const buf = Buffer.from(await res.arrayBuffer());
    const img = await loadImage(buf);
    const scale = Math.max(WIDTH / img.width, HEIGHT / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.drawImage(img, (WIDTH - drawW) / 2, (HEIGHT - drawH) / 2, drawW, drawH);
    ctx.restore();
  } catch {
    // Purely decorative — never fail cover generation over it.
  }
}

/**
 * Builds a branded cover image for one article.
 * @param productImageUrl A real Shopify product image URL for a very subtle background texture, or null.
 * @param title The article title.
 * @param category A short uppercase label (e.g. the article's primary tag), or null to omit it.
 */
export async function generateCoverImage(productImageUrl: string | null, title: string, category?: string | null): Promise<Buffer> {
  ensureFontRegistered();

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");

  // Soft, airy brand gradient — top-left ivory fading to a pale coral tint
  // bottom-right, echoing the site's .shopHero radial-accent treatment but
  // light instead of dark, for a card that reads as a clean graphic, not a
  // photo background.
  const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
  gradient.addColorStop(0, "#ffffff");
  gradient.addColorStop(1, "#ffe9ec");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  if (productImageUrl) {
    await drawFaintPhotoTexture(ctx, productImageUrl);
  }

  const centerX = WIDTH / 2;

  // Logo mark, centered near the top.
  let logoBottom = 150;
  try {
    const logo = await loadImage(fs.readFileSync(LOGO_PATH));
    const logoHeight = 56;
    const logoWidth = (logo.width / logo.height) * logoHeight;
    const logoTop = 88;
    ctx.drawImage(logo, centerX - logoWidth / 2, logoTop, logoWidth, logoHeight);
    logoBottom = logoTop + logoHeight;
  } catch {
    // Logo is optional cosmetically; never fail cover generation over it.
  }

  // Thin coral divider.
  const dividerY = logoBottom + 28;
  ctx.fillStyle = BRAND_CORAL;
  ctx.fillRect(centerX - 30, dividerY, 60, 3);

  // Uppercase category eyebrow.
  let nextY = dividerY + 44;
  if (category) {
    ctx.fillStyle = BRAND_CORAL;
    ctx.font = `700 20px "${FONT_FAMILY}"`;
    ctx.textAlign = "center";
    ctx.fillText(category.toUpperCase(), centerX, nextY);
    nextY += 50;
  }

  // Large bold title, centered, auto-shrunk to fit.
  const maxTextWidth = WIDTH - 2 * 110;
  const { size, lines } = fitTitle(ctx, title, maxTextWidth, 3, 56, 34);
  ctx.fillStyle = BRAND_NAVY;
  ctx.font = `700 ${size}px "${FONT_FAMILY}"`;
  ctx.textAlign = "center";
  const lineHeight = size * 1.2;
  lines.forEach((line, i) => ctx.fillText(line, centerX, nextY + size * 0.85 + i * lineHeight));

  return canvas.toBuffer("image/png");
}
