import type { APIRoute } from "astro";
import { storeCheckoutRequestSchema, type StoreCheckoutConfirmation } from "../../../lib/contracts/store";
import { readEnv, ConfigurationError } from "../../../lib/server/env";
import { createCustomer, findCustomerByEmail, SquareApiError } from "../../../lib/server/square";
import {
  cancelProductOrder,
  createProductOrder,
  PaymentStatusUnknownError,
  payProductOrder,
  ProductUnavailableError,
  QuoteChangedError,
} from "../../../lib/server/store";
import {
  claimOperation,
  completeOperation,
  deletePendingOperation,
  getOperation,
  OperationClaimContentionError,
  OperationLeaseLostError,
  operationFingerprint,
  renewOperationLease,
} from "../../../lib/server/operations";
import { catalogForRequest } from "../../../lib/server/catalog";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const { env: workerEnv } = await import("cloudflare:workers");
  const runtime = workerEnv as unknown as Env;
  let operationId: string | undefined;
  let fingerprint: string | undefined;
  let ownerToken: string | undefined;
  try {
    const env = readEnv(runtime as unknown as Record<string, unknown>);
    const input = storeCheckoutRequestSchema.parse(await request.json());
    const { content: catalog } = await catalogForRequest();
    operationId = input.operationId;
    fingerprint = await operationFingerprint(input);
    const existing = await getOperation<StoreCheckoutConfirmation>(
      runtime.OPERATIONS_DB,
      "checkout",
      operationId
    );
    if (existing && existing.fingerprint !== fingerprint) {
      return Response.json(
        { error: { code: "CHECKOUT_STATUS_UNKNOWN", message: "This checkout differs from an earlier payment attempt. Check your receipt or contact the studio before trying again." } },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (existing?.status === "completed" && existing.result) {
      return Response.json(existing.result, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    const claim = await claimOperation<StoreCheckoutConfirmation>(
      runtime.OPERATIONS_DB,
      "checkout",
      operationId,
      fingerprint
    );
    if (claim.operation.fingerprint !== fingerprint) {
      return Response.json(
        { error: { code: "CHECKOUT_STATUS_UNKNOWN", message: "This checkout differs from an earlier payment attempt. Check your receipt or contact the studio before trying again." } },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (claim.operation.status === "completed" && claim.operation.result) {
      return Response.json(claim.operation.result, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    if (!claim.acquired || !claim.ownerToken) {
      return Response.json(
        { error: { code: "PAYMENT_STATUS_UNKNOWN", message: "This payment is still being confirmed. Do not submit another payment. Wait a moment, then check your receipt or retry once without changing the order." } },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    ownerToken = claim.ownerToken;
    const renewLease = () => renewOperationLease(
      runtime.OPERATIONS_DB,
      "checkout",
      operationId!,
      fingerprint!,
      ownerToken!
    );
    await renewLease();
    const order = await createProductOrder({
      env,
      catalog,
      operationId: input.operationId,
      items: input.items,
      fulfillment: input.fulfillment,
      recipient: input.recipient,
    });
    let customerId: string;
    try {
      if (order.total.amount !== input.expectedTotal.amount || order.total.currency !== input.expectedTotal.currency) {
        throw new QuoteChangedError();
      }
      customerId = await findCustomerByEmail(env, input.recipient.email) ?? "";
      if (!customerId) {
        await renewLease();
        customerId = await createCustomer(env, {
          ...input.recipient,
          idempotencyKey: `${input.operationId}:customer`,
        });
      }
    } catch (error) {
      try {
        await renewLease();
        await cancelProductOrder(env, order.orderId, order.version);
      } catch (cancelError) {
        if (cancelError instanceof OperationLeaseLostError) throw cancelError;
        console.error("Square order cancellation failed before payment", { orderId: order.orderId });
      }
      throw error;
    }
    let paymentId: string;
    try {
      await renewLease();
      paymentId = await payProductOrder({
        env,
        operationId: input.operationId,
        sourceToken: input.sourceToken,
        orderId: order.orderId,
        customerId,
        total: order.total,
      });
    } catch (error) {
      const paymentOutcomeUnknown = error instanceof PaymentStatusUnknownError
        || (error instanceof SquareApiError && (error.status === 0 || error.status === 429 || error.status >= 500));
      if (paymentOutcomeUnknown) throw new PaymentStatusUnknownError();
      try {
        await renewLease();
        await cancelProductOrder(env, order.orderId, order.version);
      } catch (cancelError) {
        if (cancelError instanceof OperationLeaseLostError) throw cancelError;
        console.error("Square order cancellation failed after payment failure", { orderId: order.orderId });
      }
      throw error;
    }
    const confirmation: StoreCheckoutConfirmation = {
      orderId: order.orderId,
      paymentId,
      fulfillment: input.fulfillment,
      total: order.total,
    };
    try {
      await completeOperation(
        runtime.OPERATIONS_DB,
        "checkout",
        operationId,
        fingerprint,
        ownerToken,
        confirmation
      );
    } catch (error) {
      console.error("Checkout confirmation persistence failed", {
        operationId,
        error: error instanceof Error ? error.name : "unknown",
      });
      return Response.json(
        { error: { code: "PAYMENT_STATUS_UNKNOWN", message: "Your payment may have completed, but confirmation was interrupted. Do not submit another payment. Check your email receipt or contact the studio." } },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    return Response.json(confirmation, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const clearOperation = async () => {
      if (ownerToken && operationId && fingerprint) {
        await deletePendingOperation(runtime.OPERATIONS_DB, "checkout", operationId, fingerprint, ownerToken);
      }
    };
    if (error instanceof ProductUnavailableError) {
      await clearOperation();
      return Response.json({ error: { code: error.code, message: error.message } }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof QuoteChangedError) {
      await clearOperation();
      return Response.json({ error: { code: "QUOTE_CHANGED", message: error.message } }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof PaymentStatusUnknownError) {
      return Response.json({ error: { code: "PAYMENT_STATUS_UNKNOWN", message: error.message } }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    if (error instanceof OperationLeaseLostError || error instanceof OperationClaimContentionError) {
      return Response.json(
        { error: { code: "PAYMENT_STATUS_UNKNOWN", message: "This payment is still being confirmed. Do not submit another payment. Wait a moment, then check your receipt or retry once without changing the order." } },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (error instanceof ConfigurationError) {
      await clearOperation();
      return Response.json({ error: { message: "Checkout is temporarily unavailable." } }, { status: 503 });
    }
    if (error instanceof SquareApiError) {
      if (ownerToken && (error.status === 0 || error.status === 429 || error.status >= 500)) {
        return Response.json(
          { error: { code: "PAYMENT_STATUS_UNKNOWN", message: "Square did not confirm the checkout result. Do not start another payment. Retry once without changing the order, or check your email receipt." } },
          { status: 503, headers: { "Cache-Control": "no-store" } }
        );
      }
      await clearOperation();
      const declined = error.codes.some((code) => code.includes("CARD") || code.includes("DECLINED"));
      return Response.json(
        { error: { message: declined ? "Payment was declined. Please check your card." : "Square could not complete this order." } },
        { status: declined ? 402 : 502 }
      );
    }
    await clearOperation();
    return Response.json({ error: { message: "Please check your checkout details." } }, { status: 400 });
  }
};
