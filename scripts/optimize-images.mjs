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
  const sourceStem = basename(file, extname(file));
  const stem = rel.replaceAll("\\", "/") === "products/bengal-butter.jpg" ? "bengal-butter-v2" : sourceStem;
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

async function transparentRaster(source, width) {
  const resized = sharp(source).resize({ width, withoutEnlargement: true });
  const rgb = await resized.clone().removeAlpha().png().toBuffer();
  const alpha = await resized.clone().greyscale().threshold(250).negate().blur(0.3).png().toBuffer();
  return sharp(rgb)
    .joinChannel(alpha)
    .trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 4 })
    .png()
    .toBuffer();
}

const publicBrandDir = join(ROOT, "public", "assets", "brand");
mkdirSync(publicBrandDir, { recursive: true });
await sharp(await transparentLogo(512)).png().toFile(join(publicBrandDir, "essentials-amora-mark.png"));
const solunaSource = join(ORIGINALS, "brand", "soluna-touch-therapy-logo.jpg");
await sharp(await transparentRaster(solunaSource, 900))
  .png()
  .toFile(join(publicBrandDir, "soluna-touch-therapy-logo.png"));
const solunaMarkSource = await sharp(solunaSource)
  .extract({ left: 70, top: 160, width: 810, height: 727 })
  .png()
  .toBuffer();
const solunaMarkCorners = Buffer.from(`
  <svg width="640" height="574" xmlns="http://www.w3.org/2000/svg">
    <path d="M0 0h150L85 92 0 116Z M514 0h126v116l-83-24Z" fill="white"/>
  </svg>
`);
await sharp(await transparentRaster(solunaMarkSource, 640))
  .composite([{ input: solunaMarkCorners, blend: "dest-out" }])
  .png()
  .toFile(join(publicBrandDir, "soluna-mark-v2.png"));

const heartSvg = Buffer.from(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    <path d="M16 28.2 4.7 17.5C-1.4 11.7 2.7 3.8 9.3 3.8c3.1 0 5.4 1.8 6.7 4 1.3-2.2 3.6-4 6.7-4 6.6 0 10.7 7.9 4.6 13.7L16 28.2Z" fill="#18a9b8" stroke="#174f55" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>
`);
await sharp(heartSvg).resize(32, 32).png().toFile(join(ROOT, "public", "favicon-32x32.png"));
await sharp(heartSvg).resize(180, 180).png().toFile(join(ROOT, "public", "apple-touch-icon.png"));

const shareDir = join(OUT, "share");
mkdirSync(shareDir, { recursive: true });
await sharp(join(ROOT, "media", "social", "homepage-share.png"))
  .resize(1200, 630, { fit: "cover", position: "centre" })
  .jpeg({ quality: 88, mozjpeg: true })
  .toFile(join(shareDir, "essentials-amora-home-v2.jpg"));

console.log("Generated transparent and cropped brand marks, favicon, Apple touch icon, and 1200x630 social preview.");
