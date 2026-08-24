#!/usr/bin/env node
/**
 * Essentials Amora image pipeline.
 *
 * Reads owner/business originals from media/originals/ (never served) and
 * emits production derivatives into public/assets/img/:
 *   <name>-480w.webp, -960w.webp, -1600w.webp, -2400w.webp (≤ source width)
 *   <name>-1280w.jpg  (fallback + og:image)
 *
 * The `archive/` and `google/` subtrees are preserved as private references
 * only and are not published. Run: `npm run images`.
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ORIGINALS = join(ROOT, "media", "originals");
const OUT = join(ROOT, "public", "assets", "img");
const WIDTHS = [480, 960, 1600, 2400];
const FALLBACK_W = 1280;

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = walk(ORIGINALS).filter((f) => {
  const rel = relative(ORIGINALS, f);
  return /\.(jpe?g|png|webp)$/i.test(f) && !rel.startsWith("archive") && !rel.startsWith("google");
});

if (existsSync(OUT)) rmSync(OUT, { recursive: true });
mkdirSync(OUT, { recursive: true });

let total = 0;
for (const file of files) {
  const rel = relative(ORIGINALS, file);
  const dirRel = join(rel, "..");
  const stem = basename(file, extname(file));
  const outDir = join(OUT, dirRel);
  mkdirSync(outDir, { recursive: true });

  const meta = await sharp(file).metadata();
  const srcW = meta.width ?? FALLBACK_W;
  const widths = WIDTHS.filter((w) => w <= srcW);
  if (!widths.includes(srcW)) widths.push(srcW);

  for (const w of widths) {
    await sharp(file)
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(join(outDir, `${stem}-${w}w.webp`));
  }
  await sharp(file)
    .resize({ width: Math.min(FALLBACK_W, srcW), withoutEnlargement: true })
    .flatten({ background: "#faf6ef" })
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(join(outDir, `${stem}-${FALLBACK_W}w.jpg`));

  const kb = (n) => Math.round(statSync(n).size / 1024);
  console.log(
    `${rel}  (${srcW}px) → ${widths.map((w) => `${w}w:${kb(join(outDir, `${stem}-${w}w.webp`))}KB`).join(" ")}  jpg:${kb(join(outDir, `${stem}-${FALLBACK_W}w.jpg`))}KB`
  );
  total++;
}
console.log(`\n${total} originals → ${OUT}`);

const logoSource = join(ORIGINALS, "brand", "logo-dreamcatcher.jpg");
const white = { r: 255, g: 255, b: 255, alpha: 1 };
async function transparentLogo(size) {
  const resized = sharp(logoSource).resize(size, size, { fit: "contain", background: white });
  const rgb = await resized.clone().removeAlpha().png().toBuffer();
  const alpha = await resized.clone().greyscale().threshold(245).negate().blur(0.3).png().toBuffer();
  return sharp(rgb).joinChannel(alpha).png().toBuffer();
}

const heartSvg = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <path d="M16 28.2 4.7 17.5C-1.4 11.7 2.7 3.8 9.3 3.8c3.1 0 5.4 1.8 6.7 4 1.3-2.2 3.6-4 6.7-4 6.6 0 10.7 7.9 4.6 13.7L16 28.2Z" fill="#18a9b8" stroke="#174f55" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>
`);
await sharp(heartSvg).resize(32, 32).png().toFile(join(ROOT, "public", "favicon-32x32.png"));
await sharp(heartSvg).resize(180, 180).png().toFile(join(ROOT, "public", "apple-touch-icon.png"));

const shareDir = join(OUT, "share");
mkdirSync(shareDir, { recursive: true });
const shareOverlay = Buffer.from(`
  <svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="shade" x1="0" x2="1">
        <stop offset="0" stop-color="#241712" stop-opacity="0.94"/>
        <stop offset="0.62" stop-color="#241712" stop-opacity="0.55"/>
        <stop offset="1" stop-color="#241712" stop-opacity="0.18"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#shade)"/>
    <text x="78" y="230" fill="#f7f0e8" font-family="Georgia, serif" font-size="76" font-weight="600">Essentials Amora</text>
    <text x="82" y="304" fill="#e8a13c" font-family="Arial, sans-serif" font-size="30" font-weight="700" letter-spacing="2">BOTANICAL BODY CARE &amp; MASSAGE</text>
    <text x="82" y="365" fill="#e8ddd2" font-family="Arial, sans-serif" font-size="28">Gainesville, Florida</text>
    <rect x="82" y="407" width="128" height="5" rx="2.5" fill="#b0562f"/>
  </svg>
`);
const shareLogo = await transparentLogo(150);
await sharp(join(ORIGINALS, "services", "treatment-room.png"))
  .resize(1200, 630, { fit: "cover", position: "centre" })
  .composite([
    { input: shareOverlay, top: 0, left: 0 },
    { input: shareLogo, top: 420, left: 970 },
  ])
  .jpeg({ quality: 88, mozjpeg: true })
  .toFile(join(shareDir, "essentials-amora.jpg"));

console.log("Generated favicon, Apple touch icon, and 1200x630 social preview.");
