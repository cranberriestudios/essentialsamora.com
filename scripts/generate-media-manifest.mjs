#!/usr/bin/env node
import { readdir, stat, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUTPUT = join(ROOT, "src", "data", "media-manifest.json");

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  }));
  return files.flat();
}

function normalized(path) {
  return relative(ROOT, path).replaceAll("\\", "/");
}

function sourceCategory(path) {
  if (path.includes("/archive/")) return "Archive and historical uploads";
  if (path.startsWith("media/social/")) return "Social source artwork";
  const section = path.split("/")[2];
  return section ? `Active ${section} originals` : "Media documentation";
}

function publicCategory(path) {
  if (path.startsWith("public/qrcodes/print/")) return "QR wall cards";
  if (path.startsWith("public/qrcodes/raw/")) return "Raw QR codes";
  if (path.startsWith("public/qrcodes/")) return "QR metadata";
  if (path.startsWith("public/assets/brand/")) return "Public brand marks";
  if (path.startsWith("public/assets/img/brand/")) return "Brand image derivatives";
  if (path.startsWith("public/assets/img/products/")) return "Product image derivatives";
  if (path.startsWith("public/assets/img/services/")) return "Service image derivatives";
  if (path.startsWith("public/assets/img/erika/")) return "Portrait derivatives";
  if (path.startsWith("public/assets/img/share/")) return "Social and search previews";
  return "Site icons";
}

async function describe(path, category, publicFile = false) {
  const info = await stat(path);
  const repoPath = normalized(path);
  return {
    path: repoPath,
    category: category(repoPath),
    bytes: info.size,
    ...(publicFile ? { href: `/${repoPath.slice("public/".length)}` } : {}),
  };
}

const sourcePaths = await filesUnder(join(ROOT, "media"));
const publicPaths = [
  ...await filesUnder(join(ROOT, "public", "assets")),
  ...await filesUnder(join(ROOT, "public", "qrcodes")),
  join(ROOT, "public", "favicon.svg"),
  join(ROOT, "public", "favicon-32x32.png"),
  join(ROOT, "public", "apple-touch-icon.png"),
];

const manifest = {
  sources: await Promise.all(sourcePaths.sort().map((path) => describe(path, sourceCategory))),
  public: await Promise.all(publicPaths.sort().map((path) => describe(path, publicCategory, true))),
};

await writeFile(OUTPUT, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Indexed ${manifest.sources.length} repository media files and ${manifest.public.length} public assets.`);
