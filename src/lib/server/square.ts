import { squareBaseUrl, type SquareEnv, requireToken } from "./env";

/** Minimal typed REST client for Square. No SDK — the Worker speaks HTTP. */

export interface SquareErrorBody {
  errors?: { code?: string; detail?: string; category?: string; field?: string }[];
}

export class SquareApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly codes: string[],
    detail: string,
    public readonly fields: string[] = []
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
  accessToken?: string;
}

export async function squareFetch<T>({ env, path, method = "GET", body, accessToken }: SquareFetchOptions): Promise<T> {
  const token = accessToken ?? requireToken(env);
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${squareBaseUrl(env)}${path}`, {
      method,
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "Square-Version": env.SQUARE_API_VERSION,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await res.text();
  } catch {
    throw new SquareApiError(0, ["NETWORK"], "Square API network failure");
  }

  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    /* non-JSON body on error paths */
  }

  if (!res.ok) {
    const errors = (json as SquareErrorBody)?.errors ?? [];
    const codes = errors.map((e) => e.code ?? "UNKNOWN");
    const fields = errors.map((error) => error.field).filter((field): field is string => Boolean(field));
    const detail = errors.map((error) => error.detail).filter(Boolean).join("; ");
    throw new SquareApiError(res.status, codes, detail || `Square API ${res.status}`, fields);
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
  const result = await squareFetch<{
    availabilities?: {
      start_at?: string;
      location_id?: string;
      appointment_segments?: { duration_minutes?: number; team_member_id?: string }[];
    }[];
  }>({
    env,
    path: "/v2/bookings/availability/search",
    method: "POST",
    body: {
      query: {
        filter: {
          start_at_range: {
            start_at: startAtRange.startAt,
            end_at: startAtRange.endAt,
          },
          location_id: env.SQUARE_LOCATION_ID,
          segment_filters: [
            {
              service_variation_id: serviceVariationId,
              team_member_id_filter: { any: [env.SQUARE_TEAM_MEMBER_ID] },
            },
          ],
        },
      },
    },
  });
  return {
    availabilities: result.availabilities?.map((availability) => ({
      startAt: availability.start_at,
      locationId: availability.location_id,
      appointmentSegments: availability.appointment_segments?.map((segment) => ({
        durationMinutes: segment.duration_minutes,
        teamMemberId: segment.team_member_id,
      })),
    })),
  };
}

export interface CreateBookingResult {
  booking?: { id?: string; version?: number; status?: string; startAt?: string };
  errors?: unknown;
}

interface BusinessBookingProfileResult {
  business_booking_profile?: {
    booking_enabled?: boolean;
    support_seller_level_writes?: boolean;
  };
}

export async function getBusinessBookingStatus(env: SquareEnv): Promise<{
  bookingEnabled: boolean;
  sellerWritesEnabled: boolean;
}> {
  const result = await squareFetch<BusinessBookingProfileResult>({
    env,
    path: "/v2/bookings/business-booking-profile",
  });
  return {
    bookingEnabled: result.business_booking_profile?.booking_enabled === true,
    sellerWritesEnabled: result.business_booking_profile?.support_seller_level_writes === true,
  };
}

export async function createBooking(args: {
  env: SquareEnv;
  idempotencyKey: string;
  customerId: string;
  startAt: string;
  serviceVariationId: string;
  serviceVariationVersion: number;
  accessToken: string;
  note?: string;
}): Promise<CreateBookingResult> {
  const { env, idempotencyKey, customerId, startAt, serviceVariationId, serviceVariationVersion, accessToken, note } = args;
  return squareFetch<CreateBookingResult>({
    env,
    path: "/v2/bookings",
    method: "POST",
    accessToken,
    body: {
      idempotency_key: idempotencyKey,
      booking: {
        location_id: env.SQUARE_LOCATION_ID,
        customer_id: customerId,
        start_at: startAt,
        customer_note: note,
        appointment_segments: [
          {
            service_variation_id: serviceVariationId,
            service_variation_version: serviceVariationVersion,
            team_member_id: env.SQUARE_TEAM_MEMBER_ID,
          },
        ],
      },
    },
  });
}

export async function hasCustomerBookings(env: SquareEnv, customerId: string, accessToken: string): Promise<boolean> {
  let cursor: string | undefined;
  do {
    const query = new URLSearchParams({ customer_id: customerId, limit: "100" });
    if (cursor) query.set("cursor", cursor);
    const result = await squareFetch<{
      bookings?: { status?: string }[];
      cursor?: string;
    }>({ env, path: `/v2/bookings?${query}`, accessToken });
    if ((result.bookings ?? []).some((booking) =>
      booking.status !== "DECLINED" && !booking.status?.startsWith("CANCELLED")
    )) return true;
    cursor = result.cursor;
  } while (cursor);
  return false;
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
          email_address: { exact: email },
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
      idempotency_key: input.idempotencyKey,
      given_name: input.givenName,
      family_name: input.familyName,
      email_address: input.email,
      phone_number: input.phone,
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
    is_deleted?: boolean;
    item_variation_data?: {
      available_for_booking?: boolean;
      pricing_type?: string;
      price_money?: { amount?: number; currency?: string };
      service_duration?: number;
      location_overrides?: { location_id?: string; pricing_type?: string; price_money?: { amount?: number; currency?: string } }[];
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
  const data = res.object?.item_variation_data;
  const version = res.object?.version;
  const override = data?.location_overrides?.find((entry) => entry.location_id === env.SQUARE_LOCATION_ID);
  const price = override?.price_money ?? data?.price_money;
  const amount = price?.amount;
  const currency = price?.currency ?? "USD";
  // Square stores durations in milliseconds
  const durationMinutes = (data?.service_duration ?? 0) / 60000;
  if (res.object?.is_deleted || data?.available_for_booking === false || (override?.pricing_type ?? data?.pricing_type) === "VARIABLE_PRICING" || !version || amount === undefined || !Number.isSafeInteger(amount) || amount < 0 || currency !== "USD" || !Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw new SquareApiError(500, ["CATALOG_INCOMPLETE"], "catalog variation incomplete");
  }
  return { variationVersion: version, amount, currency, durationMinutes };
}

/* ------------------------------ payments ------------------------------ */

interface PaymentResult {
  payment?: { id?: string; status?: string };
}

export type PaymentStatus = "APPROVED" | "COMPLETED" | "CANCELED" | "FAILED" | "PENDING";

export async function authorizePayment(args: {
  env: SquareEnv;
  idempotencyKey: string;
  sourceToken: string;
  customerId: string;
  amount: number;
  currency: string;
  note: string;
}): Promise<{ id: string; status: PaymentStatus }> {
  const { env, idempotencyKey, sourceToken, customerId, amount, currency, note } = args;
  const res = await squareFetch<PaymentResult>({
    env,
    path: "/v2/payments",
    method: "POST",
    body: {
      idempotency_key: idempotencyKey,
      source_id: sourceToken,
      customer_id: customerId,
      location_id: env.SQUARE_LOCATION_ID,
      amount_money: { amount, currency },
      autocomplete: false,
      note,
    },
  });
  if (!res.payment?.id || !res.payment.status || !["APPROVED", "PENDING"].includes(res.payment.status)) {
    throw new SquareApiError(402, ["PAYMENT_FAILED"], "payment authorization failed");
  }
  return { id: res.payment.id, status: res.payment.status as "APPROVED" | "PENDING" };
}

export async function getPayment(env: SquareEnv, paymentId: string): Promise<PaymentStatus> {
  const res = await squareFetch<PaymentResult>({ env, path: `/v2/payments/${encodeURIComponent(paymentId)}` });
  if (!res.payment?.status) throw new SquareApiError(500, ["PAYMENT"], "payment status missing");
  return res.payment.status as PaymentStatus;
}

export async function completePayment(env: SquareEnv, paymentId: string): Promise<void> {
  const res = await squareFetch<PaymentResult>({ env, path: `/v2/payments/${encodeURIComponent(paymentId)}/complete`, method: "POST" });
  if (res.payment?.status !== "COMPLETED") {
    throw new SquareApiError(500, ["PAYMENT_STATUS_UNKNOWN"], "payment completion not confirmed");
  }
}

export async function cancelPayment(env: SquareEnv, paymentId: string): Promise<void> {
  await squareFetch({ env, path: `/v2/payments/${encodeURIComponent(paymentId)}/cancel`, method: "POST" });
}

export async function cancelBooking(env: SquareEnv, bookingId: string, version: number, accessToken: string, idempotencyKey: string): Promise<void> {
  await squareFetch({
    env,
    path: `/v2/bookings/${encodeURIComponent(bookingId)}/cancel`,
    method: "POST",
    accessToken,
    body: { idempotency_key: idempotencyKey, booking_version: version },
  });
}
