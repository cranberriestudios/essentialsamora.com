import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { normalizeSquareContent } from "../src/lib/catalog/normalize.js";

export { normalizeSquareContent };

function required(value, field) {
  if (value === undefined || value === null || value === "") throw new Error(`Square catalog is missing ${field}`);
  return value;
}

async function squareFetch(path) {
  const environment = required(process.env.SQUARE_ENVIRONMENT, "SQUARE_ENVIRONMENT");
  const token = required(process.env.SQUARE_ACCESS_TOKEN, "SQUARE_ACCESS_TOKEN");
  const apiVersion = required(process.env.SQUARE_API_VERSION, "SQUARE_API_VERSION");
  const base = environment === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
  const response = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, "Square-Version": apiVersion } });
  if (!response.ok) throw new Error(`Square content sync failed (${response.status})`);
  return response.json();
}

async function squareFetchAll(path) {
  const objects = [];
  let cursor;
  do {
    const query = new URLSearchParams({ types: "ITEM,IMAGE" });
    if (cursor) query.set("cursor", cursor);
    const page = await squareFetch(`${path}?${query}`);
    objects.push(...(page.objects ?? []));
    cursor = page.cursor;
  } while (cursor);
  return objects;
}

export async function syncSquareContent() {
  let locationId;
  let objects;
  if (process.env.SQUARE_CONTENT_URL) {
    const token = required(process.env.SQUARE_CONTENT_EXPORT_TOKEN, "SQUARE_CONTENT_EXPORT_TOKEN");
    const response = await fetch(process.env.SQUARE_CONTENT_URL, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Square content export failed (${response.status})`);
    const exported = await response.json();
    locationId = required(exported.locationId, "exported locationId");
    objects = exported.objects ?? [];
  } else {
    locationId = required(process.env.SQUARE_LOCATION_ID, "SQUARE_LOCATION_ID");
    objects = await squareFetchAll("/v2/catalog/list");
  }

  const output = normalizeSquareContent(objects, locationId);
  await writeFile(new URL("../src/data/square-content.generated.json", import.meta.url), `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Synced ${Object.keys(output.services).length} services and ${Object.keys(output.products).length} products from Square.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(new URL(`file://${process.argv[1]}`))) {
  syncSquareContent().catch((error) => {
    console.error(error instanceof Error ? error.message : "Square content sync failed");
    process.exitCode = 1;
  });
}
