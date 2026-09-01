import type { APIRoute } from "astro";
import { readEnv } from "../../../lib/server/env";
import { squareFetch } from "../../../lib/server/square";

export const prerender = false;

function tokensMatch(actual: string, expected: string): boolean {
  if (actual.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= actual.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

/** Protected build-time export. It never returns credentials or customer data. */
export const GET: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  let env;
  try {
    env = readEnv(workerEnv as unknown as Record<string, unknown>);
  } catch {
    return Response.json({ error: "catalog export not configured" }, { status: 503 });
  }

  const expected = env.SQUARE_CONTENT_EXPORT_TOKEN;
  const actual = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!expected || !tokensMatch(actual, expected)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const objects: unknown[] = [];
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ types: "ITEM,IMAGE" });
    if (cursor) query.set("cursor", cursor);
    const page = await squareFetch<{ objects?: unknown[]; cursor?: string }>({
      env,
      path: `/v2/catalog/list?${query}`,
    });
    objects.push(...(page.objects ?? []));
    cursor = page.cursor;
  } while (cursor);

  return Response.json(
    { objects, locationId: env.SQUARE_LOCATION_ID },
    { headers: { "Cache-Control": "private, no-store" } },
  );
};
