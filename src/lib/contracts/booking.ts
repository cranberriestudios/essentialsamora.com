import { z } from "zod";

/** Shared browser ↔ Worker contracts. Never include secrets or card data. */

export const serviceKeySchema = z
  .string()
  .regex(/^[a-z0-9-]+:\d+$/, "invalid service key");

export const availabilityRequestSchema = z.object({
  serviceKey: serviceKeySchema,
  /** YYYY-MM-DD, interpreted in the studio timezone */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type AvailabilityRequest = z.infer<typeof availabilityRequestSchema>;

export interface AvailabilitySlot {
  /** ISO-8601 start time returned by Square (UTC offset included) */
  startAt: string;
  /** Human label, formatted in the studio timezone */
  label: string;
}

export interface AvailabilityResponse {
  date: string;
  timezone: string;
  durationMinutes: number;
  slots: AvailabilitySlot[];
}

function isPlausiblePhone(value: string): boolean {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 10) return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits);
  if (digits.length === 11 && digits.startsWith("1")) {
    return /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits);
  }
  return digits.length >= 7 && digits.length <= 15;
}

export const customerSchema = z.object({
  givenName: z.string().trim().min(1, "First name is required").max(60),
  familyName: z.string().trim().min(1, "Last name is required").max(60),
  email: z.string().trim().email("Valid email is required").max(254),
  phone: z
    .string()
    .trim()
    .min(7, "Phone number is required")
    .max(32)
    .refine(isPlausiblePhone, "Please enter a valid phone number"),
});
export type CustomerInput = z.infer<typeof customerSchema>;

export const paymentMethodSchema = z.enum(["AT_VISIT", "PAY_NOW"]);

export const createBookingRequestSchema = z.object({
  operationId: z.string().uuid(),
  serviceKey: serviceKeySchema,
  startAt: z.string().datetime({ offset: true }),
  customer: customerSchema,
  note: z.string().trim().max(500).optional(),
  paymentMethod: paymentMethodSchema.default("AT_VISIT"),
  sourceToken: z.string().trim().min(1).max(2048).optional(),
  promoCode: z.string().trim().toUpperCase().max(32).optional(),
  expectedTotal: z.object({ amount: z.number().int().nonnegative(), currency: z.string().length(3) }).optional(),
});
export type CreateBookingRequest = z.infer<typeof createBookingRequestSchema>;

export const bookingQuoteRequestSchema = z.object({
  serviceKey: serviceKeySchema,
  email: z.string().trim().email().max(254),
  promoCode: z.string().trim().toUpperCase().max(32).optional(),
});

export interface BookingQuote {
  total: { amount: number; currency: string };
  discount: { amount: number; code: string } | null;
}

export interface BookingConfirmation {
  bookingId: string;
  serviceName: string;
  startAt: string;
  displayTime: string;
  timezone: string;
  durationMinutes: number;
  paymentMethod: "AT_VISIT" | "PAY_NOW";
  total: { amount: number; currency: string };
  amountDueAtVisit?: { amount: number; currency: string };
  amountPaid?: { amount: number; currency: string };
  paymentId?: string;
  discount?: { amount: number; code: string };
}

export const apiErrorCodes = [
  "VALIDATION",
  "SERVICE_NOT_CONFIGURED",
  "SLOT_UNAVAILABLE",
  "BOOKING_STATUS_UNKNOWN",
  "PAYMENT_DECLINED",
  "PAYMENT_FAILED",
  "PAYMENT_STATUS_UNKNOWN",
  "QUOTE_CHANGED",
  "PROMO_NOT_ELIGIBLE",
  "RATE_LIMITED",
  "BOOKING_FAILED",
  "SQUARE_UNAVAILABLE",
  "CONFIGURATION",
] as const;
export type ApiErrorCode = (typeof apiErrorCodes)[number];

export interface ApiError {
  error: { code: ApiErrorCode; message: string; field?: keyof CustomerInput };
}

/** Public, non-secret Square client configuration for the Web Payments SDK. */
export interface PublicSquareConfig {
  applicationId: string;
  locationId: string;
  environment: "sandbox" | "production";
  timezone: string;
}
