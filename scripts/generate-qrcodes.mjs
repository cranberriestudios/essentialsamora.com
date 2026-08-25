#!/usr/bin/env node
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import jsQR from "jsqr";
import QRCode from "qrcode";
import sharp from "sharp";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, "public", "qrcodes");
const RAW = join(OUT, "raw");
const PRINT = join(OUT, "print");
const LOGO = join(ROOT, "media", "originals", "brand", "logo-dreamcatcher.jpg");
const destinations = JSON.parse(await readFile(join(ROOT, "src", "data", "qr-destinations.json"), "utf8"));

const escapeXml = (value) => value.replace(/[<>&"']/g, (character) => ({
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
  '"': "&quot;",
  "'": "&apos;",
})[character]);

async function decode(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data;
}

await rm(OUT, { recursive: true, force: true });
await mkdir(RAW, { recursive: true });
await mkdir(PRINT, { recursive: true });

for (const destination of destinations) {
  const rawFile = join(RAW, `qrcode_${destination.slug}.png`);
  const printFile = join(PRINT, `qrcode_print-${destination.slug}.png`);
  const rawQr = await QRCode.toBuffer(destination.target, {
    type: "png",
    width: 1200,
    margin: 4,
    errorCorrectionLevel: "H",
    color: { dark: "#2e1f1a", light: "#ffffff" },
  });
  await writeFile(rawFile, rawQr);

  const qrForPrint = await sharp(rawQr).resize(800, 800).png().toBuffer();
  const logo = await sharp(LOGO).resize(92, 92, { fit: "cover" }).jpeg().toBuffer();
  const background = Buffer.from(`
    <svg width="1103" height="1426" xmlns="http://www.w3.org/2000/svg">
      <rect width="1103" height="1426" fill="#faf6ef"/>
      <rect x="34" y="34" width="1035" height="1358" rx="42" fill="none" stroke="#b699ba" stroke-width="4"/>
      <path d="M34 178H1069" stroke="#2a9297" stroke-width="8"/>
      <circle cx="78" cy="82" r="22" fill="#ffd1ea"/>
      <circle cx="1025" cy="1344" r="30" fill="#d8f2ef"/>
      <text x="551.5" y="225" text-anchor="middle" fill="#7a477e" font-family="Arial, sans-serif" font-size="24" font-weight="700" letter-spacing="5">${escapeXml(destination.eyebrow.toUpperCase())}</text>
      <text x="551.5" y="290" text-anchor="middle" fill="#2e1f1a" font-family="Georgia, serif" font-size="56" font-weight="600">${escapeXml(destination.label)}</text>
      <rect x="126" y="327" width="851" height="851" rx="30" fill="#ffffff" stroke="#e5d9c9" stroke-width="3"/>
      <text x="551.5" y="1248" text-anchor="middle" fill="#5c4a41" font-family="Arial, sans-serif" font-size="25">Open your camera and scan the code</text>
      <text x="551.5" y="1302" text-anchor="middle" fill="#7a477e" font-family="Georgia, serif" font-size="34" font-weight="600">Essentials Amora</text>
      <text x="551.5" y="1344" text-anchor="middle" fill="#5c4a41" font-family="Arial, sans-serif" font-size="20" letter-spacing="3">GAINESVILLE, FLORIDA</text>
    </svg>
  `);

  await sharp(background)
    .composite([
      { input: logo, left: 506, top: 63 },
      { input: qrForPrint, left: 151, top: 352 },
    ])
    .withMetadata({ density: 300 })
    .png({ compressionLevel: 9 })
    .toFile(printFile);

  const decodedRaw = await decode(rawFile);
  const decodedPrint = await decode(printFile);
  if (decodedRaw !== destination.target || decodedPrint !== destination.target) {
    throw new Error(`QR verification failed for ${destination.slug}`);
  }
  console.log(`${destination.slug}: raw + print verified -> ${destination.target}`);
}

await writeFile(join(OUT, "manifest.json"), `${JSON.stringify(destinations, null, 2)}\n`);
console.log(`Generated ${destinations.length * 2} verified QR graphics in ${dirname(RAW)}`);
