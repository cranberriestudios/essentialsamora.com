import { afterEach, describe, expect, it, vi } from "vitest";
import type { SquareEnv } from "../../src/lib/server/env";
import { checkBookingAuthorization, getBookingAccessToken, maintainBookingAuthorization } from "../../src/lib/server/square-oauth";

const DAY = 86400000;
const env: SquareEnv = {
  SQUARE_ENVIRONMENT: "production", SQUARE_API_VERSION: "2026-08-19",
  SQUARE_APPLICATION_ID: "application-id", SQUARE_APPLICATION_SECRET: "test-secret",
  SQUARE_MERCHANT_ID: "merchant-id", SQUARE_LOCATION_ID: "location-id",
  SQUARE_TEAM_MEMBER_ID: "team-member-id", SQUARE_ACCESS_TOKEN: "commerce-token",
  PUBLIC_SITE_URL: "https://example.com", BOOKING_TIMEZONE: "America/New_York",
};
const expiry = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const token = (days = 29) => ({ accessToken: "old-token", refreshToken: "refresh-token", merchantId: env.SQUARE_MERCHANT_ID, expiresAt: expiry(days) });
const kv = (record: unknown) => {
  const get = vi.fn().mockResolvedValue(record);
  const put = vi.fn().mockResolvedValue(undefined);
  return { store: { get, put } as unknown as KVNamespace, put, get };
};
const response = (body: unknown, status = 200) => Response.json(body, { status });
const statusBody = () => ({ merchant_id: env.SQUARE_MERCHANT_ID, client_id: env.SQUARE_APPLICATION_ID, scopes: ["APPOINTMENTS_WRITE"], expires_at: expiry(30) });
const refreshBody = () => ({ merchant_id: env.SQUARE_MERCHANT_ID, access_token: "new-token", refresh_token: "refresh-token", expires_at: expiry(30) });

afterEach(() => vi.unstubAllGlobals());

describe("Square booking OAuth reliability", () => {
  it("introspects a valid booking token without refreshing or writing KV", async () => {
    const { store, put } = kv(token());
    const fetch = vi.fn().mockResolvedValue(response(statusBody()));
    vi.stubGlobal("fetch", fetch);
    await expect(checkBookingAuthorization(env, store)).resolves.toEqual({ renewalHealthy: true });
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/oauth2/token/status"), expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer old-token" }) }));
    expect(put).not.toHaveBeenCalled();
  });

  it("reports overdue renewal before the access token expires", async () => {
    const { store, put } = kv(token(20));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(statusBody())));
    await expect(checkBookingAuthorization(env, store)).resolves.toEqual({ renewalHealthy: false });
    expect(put).not.toHaveBeenCalled();
  });

  it.each([null, { ...token(), merchantId: "wrong" }, { ...token(), expiresAt: "invalid" }, { ...token(), refreshToken: "" }])("rejects invalid stored authorization", async (record) => {
    const { store } = kv(record);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(checkBookingAuthorization(env, store)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects an expired access token on the read-only probe", async () => {
    const { store, put } = kv(token(-1));
    await expect(checkBookingAuthorization(env, store)).rejects.toThrow("expired");
    expect(put).not.toHaveBeenCalled();
  });

  it.each([{ scopes: ["PAYMENTS_WRITE"] }, { merchant_id: "wrong" }, { client_id: "wrong" }, { expires_at: "bad" }])("rejects incorrect introspection data", async (patch) => {
    const { store } = kv(token());
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ ...statusBody(), ...patch })));
    await expect(checkBookingAuthorization(env, store)).rejects.toThrow();
  });

  it("does not refresh an already healthy token during maintenance", async () => {
    const { store, put } = kv(token());
    const fetch = vi.fn().mockResolvedValue(response(statusBody()));
    vi.stubGlobal("fetch", fetch);
    await maintainBookingAuthorization(env, store);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
  });

  it.each([23, -1])("renews proactively and recovers expired access tokens (%s days)", async (days) => {
    const { store, put } = kv(token(days));
    const fetch = vi.fn().mockResolvedValueOnce(response(refreshBody())).mockResolvedValueOnce(response(statusBody()));
    vi.stubGlobal("fetch", fetch);
    await maintainBookingAuthorization(env, store);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toMatchObject({ grant_type: "refresh_token", scopes: ["APPOINTMENTS_WRITE"], refresh_token: "refresh-token" });
    expect(put).toHaveBeenCalledWith("booking-token", expect.stringContaining("new-token"));
  });

  it("recovers an individually revoked access token once", async () => {
    const { store, put } = kv(token());
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(response({}, 401)).mockResolvedValueOnce(response(refreshBody())).mockResolvedValueOnce(response(statusBody())));
    await maintainBookingAuthorization(env, store);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it.each([401, 429, 503])("preserves the existing grant if renewal fails (%s)", async (http) => {
    const { store, put } = kv(token(23));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({}, http)));
    await expect(maintainBookingAuthorization(env, store)).rejects.toMatchObject({ status: http });
    expect(put).not.toHaveBeenCalled();
  });

  it("preserves the grant if Square returns malformed renewal credentials", async () => {
    const { store, put } = kv(token(23));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ ...refreshBody(), expires_at: "bad" })));
    await expect(maintainBookingAuthorization(env, store)).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
  });

  it("keeps emergency renewal in the booking creation path", async () => {
    const { store, put } = kv(token(-1));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(refreshBody())));
    await expect(getBookingAccessToken(env, store)).resolves.toBe("new-token");
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("fails readiness if the refresh secret is missing", async () => {
    const { store } = kv(token());
    await expect(checkBookingAuthorization({ ...env, SQUARE_APPLICATION_SECRET: undefined }, store)).rejects.toThrow();
  });
});
