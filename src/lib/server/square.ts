import { squareBaseUrl, type SquareEnv, requireToken } from "./env";

/** Minimal typed REST client for Square. No SDK — the Worker speaks HTTP. */

export interface SquareErrorBody {
  errors?: { code?: string; detail?: string; category?: string }[];
}

export class SquareApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly codes: string[],
    detail: string
  ) {
    super(detail);
    this.name = "SquareApiError";
  }
}

interface SquareFetchOptions {
  env: SquareEnv;
  path: string;
  method?: string;
  body?: unknown;
}

export async function squareFetch<T>({ env, path, method = "GET", body }: SquareFetchOptions): Promise<T> {
  const token = requireToken(env);
  let res: Response;
  try {
    res = await fetch(`${squareBaseUrl(env)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Square-Version": env.SQUARE_API_VERSION,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new SquareApiError(0, ["NETWORK"], "Square API network failure");
  }

  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON body on error paths */
  }

  if (!res.ok) {
    const errors = (json as SquareErrorBody)?.errors ?? [];
    const codes = errors.map((e) => e.code ?? "UNKNOWN");
    throw new SquareApiError(res.status, codes, `Square API ${res.status}`);
  }
  return json as T;
}

/* ------------------------------ bookings ------------------------------ */

export interface AvailabilitySearchResult {
  availabilities?: {
    startAt?: string;
    locationId?: string;
    appointmentSegments?: { durationMinutes?: number; teamMemberId?: string }[];
  }[];
}

export async function searchAvailability(args: {
  env: SquareEnv;
  serviceVariationId: string;
  startAtRange: { startAt: string; endAt: string };
}): Promise<AvailabilitySearchResult> {
  const { env, serviceVariationId, startAtRange } = args;
  return squareFetch<AvailabilitySearchResult>({
    env,
    path: "/v2/bookings/availability/search",
    method: "POST",
    body: {
      query: {
        filter: {
          startAtRange,
          locationId: env.SQUARE_LOCATION_ID,
          segmentFilters: [
            {
              serviceVariationId,
              teamMemberIdFilter: { any: [env.SQUARE_TEAM_MEMBER_ID] },
            },
          ],
        },
      },
    },
  });
}

export interface CreateBookingResult {
  booking?: { id?: string; status?: string; startAt?: string };
  errors?: unknown;
}

export async function createBooking(args: {
  env: SquareEnv;
  idempotencyKey: string;
  customerId: string;
  startAt: string;
  durationMinutes: number;
  serviceVariationId: string;
  serviceVariationVersion: number;
  note?: string;
}): Promise<CreateBookingResult> {
  const { env, idempotencyKey, customerId, startAt, durationMinutes, serviceVariationId, serviceVariationVersion, note } = args;
  return squareFetch<CreateBookingResult>({
    env,
    path: "/v2/bookings",
    method: "POST",
    body: {
      idempotencyKey,
      booking: {
        locationId: env.SQUARE_LOCATION_ID,
        customerId,
        startAt,
        customerNote: note,
        appointmentSegments: [
          {
            durationMinutes,
            serviceVariationId,
            serviceVariationVersion,
            teamMemberId: env.SQUARE_TEAM_MEMBER_ID,
          },
        ],
      },
    },
  });
}

/* ------------------------------ customers ----------------------------- */

interface CustomerSearchResult {
  customers?: { id?: string }[];
}

export async function findCustomerByEmail(env: SquareEnv, email: string): Promise<string | undefined> {
  const res = await squareFetch<CustomerSearchResult>({
    env,
    path: "/v2/customers/search",
    method: "POST",
    body: {
      query: {
        filter: {
          emailAddress: { exact: email },
        },
      },
      limit: 1,
    },
  });
  return res.customers?.[0]?.id;
}

interface CreateCustomerResult {
  customer?: { id?: string };
}

export async function createCustomer(
  env: SquareEnv,
  input: { givenName: string; familyName: string; email: string; phone: string; idempotencyKey: string }
): Promise<string> {
  const res = await squareFetch<CreateCustomerResult>({
    env,
    path: "/v2/customers",
    method: "POST",
    body: {
      idempotencyKey: input.idempotencyKey,
      givenName: input.givenName,
      familyName: input.familyName,
      emailAddress: input.email,
      phoneNumber: input.phone,
    },
  });
  if (!res.customer?.id) throw new SquareApiError(500, ["CUSTOMER_CREATE"], "customer id missing");
  return res.customer.id;
}

/* -------------------------------- catalog ----------------------------- */

export interface CatalogVariation {
  object?: {
    id?: string;
    version?: number;
    itemVariationData?: {
      priceMoney?: { amount?: number; currency?: string };
      serviceDuration?: number;
    };
  };
}

/** Authoritative price/duration/version for a service variation. */
export async function getServiceVariation(env: SquareEnv, variationId: string): Promise<{
  variationVersion: number;
  amount: number;
  currency: string;
  durationMinutes: number;
}> {
  const res = await squareFetch<CatalogVariation>({
    env,
    path: `/v2/catalog/object/${encodeURIComponent(variationId)}`,
  });
  const data = res.object?.itemVariationData;
  const version = res.object?.version;
  const amount = data?.priceMoney?.amount;
  const currency = data?.priceMoney?.currency ?? "USD";
  // Square stores durations in milliseconds
  const durationMinutes = data?.serviceDuration ? Math.round(data.serviceDuration / 60000) : NaN;
  if (!version || amount === undefined || !Number.isFinite(durationMinutes)) {
    throw new SquareApiError(500, ["CATALOG_INCOMPLETE"], "catalog variation incomplete");
  }
  return { variationVersion: version, amount, currency, durationMinutes };
}

/* ------------------------------ payments ------------------------------ */

interface PaymentResult {
  payment?: { id?: string; status?: string };
}

export async function authorizePayment(args: {
  env: SquareEnv;
  idempotencyKey: string;
  sourceToken: string;
  customerId: string;
  amount: number;
  currency: string;
  note: string;
}): Promise<string> {
  const { env, idempotencyKey, sourceToken, customerId, amount, currency, note } = args;
  const res = await squareFetch<PaymentResult>({
    env,
    path: "/v2/payments",
    method: "POST",
    body: {
      idempotencyKey,
      sourceId: sourceToken,
      customerId,
      locationId: env.SQUARE_LOCATION_ID,
      amountMoney: { amount, currency },
      autocomplete: false,
      note,
    },
  });
  if (!res.payment?.id) throw new SquareApiError(500, ["PAYMENT"], "payment id missing");
  return res.payment.id;
}

export async function completePayment(env: SquareEnv, paymentId: string): Promise<void> {
  await squareFetch({ env, path: `/v2/payments/${encodeURIComponent(paymentId)}/complete`, method: "POST" });
}

export async function cancelPayment(env: SquareEnv, paymentId: string): Promise<void> {
  await squareFetch({ env, path: `/v2/payments/${encodeURIComponent(paymentId)}/cancel`, method: "POST" });
}
