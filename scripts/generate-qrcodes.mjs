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
const ESSENTIALS_MARK = join(ROOT, "public", "assets", "brand", "essentials-amora-mark.png");
const SOLUNA_LOGO = join(ROOT, "public", "assets", "brand", "soluna-touch-therapy-logo.png");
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

  const qrForPrint = await sharp(rawQr).resize(680, 680).png().toBuffer();
  const essentialsMark = await sharp(ESSENTIALS_MARK).resize(112, 112, { fit: "contain" }).png().toBuffer();
  const solunaLogo = await sharp(SOLUNA_LOGO).resize(142, 132, { fit: "contain" }).png().toBuffer();
  const combinedDivider = Buffer.from('<svg width="2" height="72" xmlns="http://www.w3.org/2000/svg"><path d="M1 0v72" stroke="#b699ba" stroke-width="2"/></svg>');
  const brandMarks = destination.brand === "combined"
    ? [
        { input: essentialsMark, left: 456, top: 70 },
        { input: combinedDivider, left: 590, top: 90 },
        { input: solunaLogo, left: 612, top: 60 },
      ]
    : destination.brand === "soluna"
      ? [{ input: solunaLogo, left: 529, top: 60 }]
      : [{ input: essentialsMark, left: 544, top: 70 }];
  const brandName = destination.brand === "soluna" ? "Soluna Touch Therapy" : "Essentials Amora";
  const background = Buffer.from(`
    <svg width="1200" height="1600" xmlns="http://www.w3.org/2000/svg">
      <rect width="1200" height="1600" fill="#fbf8f2"/>
      <path d="M0 0h300C134 84 70 205 0 360Z" fill="#f3eadf"/>
      <path d="M1200 1600H900c166-84 230-205 300-360Z" fill="#f5e5ee"/>
      <path d="M92 252H1108" stroke="#c5a8c7" stroke-width="2"/>
      <text x="600" y="318" text-anchor="middle" fill="#6c7545" font-family="Arial, sans-serif" font-size="22" font-weight="700" letter-spacing="6">${escapeXml(destination.eyebrow.toUpperCase())}</text>
      <text x="600" y="390" text-anchor="middle" fill="#2e1f1a" font-family="Georgia, serif" font-size="52" font-weight="600">${escapeXml(destination.label)}</text>
      <rect x="214" y="456" width="772" height="772" rx="10" fill="#ffffff" stroke="#d9cdbc" stroke-width="2"/>
      <rect x="198" y="440" width="804" height="804" rx="18" fill="none" stroke="#b699ba" stroke-width="1"/>
      <text x="600" y="1336" text-anchor="middle" fill="#5c4a41" font-family="Arial, sans-serif" font-size="23" letter-spacing="2">OPEN YOUR CAMERA · SCAN THE CODE</text>
      <text x="600" y="1412" text-anchor="middle" fill="#7a477e" font-family="Georgia, serif" font-size="38" font-weight="600">${escapeXml(brandName)}</text>
      <text x="600" y="1462" text-anchor="middle" fill="#5c4a41" font-family="Arial, sans-serif" font-size="19" letter-spacing="3">GAINESVILLE, FLORIDA</text>
      <text x="600" y="1525" text-anchor="middle" fill="#217b80" font-family="Georgia, serif" font-size="28">♥</text>
    </svg>
  `);

  await sharp(background)
    .composite([
      ...brandMarks,
      { input: qrForPrint, left: 260, top: 502 },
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
