import type { APIRoute } from "astro";
import { getOperation, type OperationKind } from "../../../../lib/server/operations";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const kind = params.kind as OperationKind | undefined;
  const operationId = params.id;
  if (
    (kind !== "booking" && kind !== "checkout") ||
    !operationId ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId)
  ) {
    return Response.json({ error: { message: "Unknown operation." } }, { status: 404 });
  }

  const { env } = await import("cloudflare:workers");
  const operation = await getOperation(env.OPERATIONS_DB, kind, operationId);
  if (!operation) {
    return Response.json({ status: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json(
    { status: operation.status, ...(operation.result ? { result: operation.result } : {}) },
    { headers: { "Cache-Control": "no-store" } }
  );
};
