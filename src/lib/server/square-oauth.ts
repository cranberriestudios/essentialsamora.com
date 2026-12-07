import { ConfigurationError, squareBaseUrl, type SquareEnv } from "./env";
import { squareFetch, SquareApiError, type SquareErrorBody } from "./square";

const TOKEN_KEY = "booking-token";
const STATE_PREFIX = "oauth-state:";
const DAY_MS = 24 * 60 * 60_000;
// Square code-flow access tokens expire in 30 days. Renew at age six days.
const RENEW_WINDOW_MS = 24 * DAY_MS;
const ALERT_WINDOW_MS = 22 * DAY_MS;
const REFRESH_WINDOW_MS = DAY_MS;

interface OAuthToken {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  merchantId: string;
}

interface SquareOAuthResponse {
  access_token?: string;
  refresh_token?: string;
  expires_at?: string;
  merchant_id?: string;
  errors?: SquareErrorBody["errors"];
}

function requireOAuthSecret(env: SquareEnv): string {
  if (!env.SQUARE_APPLICATION_SECRET) {
    throw new ConfigurationError("SQUARE_APPLICATION_SECRET is not set");
  }
  return env.SQUARE_APPLICATION_SECRET;
}

function parseToken(result: SquareOAuthResponse, expectedMerchantId: string): OAuthToken {
  if (
    !result.access_token ||
    !result.refresh_token ||
    !result.expires_at ||
    !Number.isFinite(Date.parse(result.expires_at)) ||
    Date.parse(result.expires_at) <= Date.now() ||
    result.merchant_id !== expectedMerchantId
  ) {
    throw new ConfigurationError("Square OAuth returned incomplete or mismatched merchant credentials");
  }
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    expiresAt: result.expires_at,
    merchantId: result.merchant_id,
  };
}

async function obtainToken(env: SquareEnv, body: Record<string, unknown>): Promise<OAuthToken> {
  let response: Response;
  try {
    response = await fetch(`${squareBaseUrl(env)}/oauth2/token`, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "Content-Type": "application/json",
        "Square-Version": env.SQUARE_API_VERSION,
      },
      body: JSON.stringify({
        client_id: env.SQUARE_APPLICATION_ID,
        client_secret: requireOAuthSecret(env),
        ...body,
      }),
    });
  } catch {
    throw new SquareApiError(0, ["NETWORK"], "Square OAuth network failure");
  }

  const result = (await response.json().catch(() => ({}))) as SquareOAuthResponse;
  if (!response.ok) {
    const errors = result.errors ?? [];
    throw new SquareApiError(
      response.status,
      errors.map((error) => error.code ?? "OAUTH"),
      errors.map((error) => error.detail).filter(Boolean).join("; ") || "Square OAuth failed"
    );
  }
  return parseToken(result, env.SQUARE_MERCHANT_ID);
}

export async function createOAuthState(store: KVNamespace): Promise<string> {
  const state = crypto.randomUUID();
  await store.put(`${STATE_PREFIX}${state}`, "1", { expirationTtl: 600 });
  return state;
}

export async function consumeOAuthState(store: KVNamespace, state: string): Promise<boolean> {
  const key = `${STATE_PREFIX}${state}`;
  const found = await store.get(key);
  if (!found) return false;
  await store.delete(key);
  return true;
}

export function authorizationUrl(env: SquareEnv, state: string): string {
  const url = new URL(`${squareBaseUrl(env)}/oauth2/authorize`);
  url.searchParams.set("client_id", env.SQUARE_APPLICATION_ID);
  url.searchParams.set("scope", "APPOINTMENTS_WRITE");
  url.searchParams.set("session", "false");
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeAuthorizationCode(
  env: SquareEnv,
  store: KVNamespace,
  code: string
): Promise<void> {
  const token = await obtainToken(env, {
    grant_type: "authorization_code",
    code,
  });
  await store.put(TOKEN_KEY, JSON.stringify(token));
}

export async function hasBookingAuthorization(
  env: SquareEnv,
  store: KVNamespace
): Promise<boolean> {
  const token = await store.get<OAuthToken>(TOKEN_KEY, "json");
  return token?.merchantId === env.SQUARE_MERCHANT_ID;
}

async function readBookingToken(env: SquareEnv, store: KVNamespace): Promise<OAuthToken> {
  const token = await store.get<OAuthToken>(TOKEN_KEY, "json");
  if (!token || token.merchantId !== env.SQUARE_MERCHANT_ID ||
      typeof token.accessToken !== "string" || !token.accessToken ||
      typeof token.refreshToken !== "string" || !token.refreshToken ||
      !Number.isFinite(Date.parse(token.expiresAt))) {
    throw new ConfigurationError("Square booking OAuth is not authorized or the stored token is invalid");
  }
  return token;
}

async function refreshBookingToken(env: SquareEnv, store: KVNamespace, token: OAuthToken): Promise<OAuthToken> {
  const refreshed = await obtainToken(env, {
    grant_type: "refresh_token",
    refresh_token: token.refreshToken,
    scopes: ["APPOINTMENTS_WRITE"],
  });
  // Authorization-code flow refresh tokens are reusable. Persist only a
  // complete, merchant-matched response; never erase the previous grant.
  await store.put(TOKEN_KEY, JSON.stringify(refreshed));
  return refreshed;
}

async function verifyAccessToken(env: SquareEnv, token: OAuthToken): Promise<void> {
  if (Date.parse(token.expiresAt) <= Date.now()) {
    throw new ConfigurationError("Square booking access token has expired");
  }
  const result = await squareFetch<{
    merchant_id?: string;
    client_id?: string;
    scopes?: string[];
    expires_at?: string;
  }>({ env, path: "/oauth2/token/status", method: "POST", accessToken: token.accessToken });
  if (result.merchant_id !== env.SQUARE_MERCHANT_ID ||
      result.client_id !== env.SQUARE_APPLICATION_ID ||
      !Array.isArray(result.scopes) || !result.scopes.includes("APPOINTMENTS_WRITE") ||
      !result.expires_at || !(Date.parse(result.expires_at) > Date.now())) {
    throw new ConfigurationError("Square booking token lacks valid merchant, application, scope or expiration");
  }
}

/** Read-only readiness probe. Public callers must never trigger OAuth refreshes. */
export async function checkBookingAuthorization(env: SquareEnv, store: KVNamespace): Promise<{ renewalHealthy: boolean }> {
  requireOAuthSecret(env);
  const token = await readBookingToken(env, store);
  await verifyAccessToken(env, token);
  return { renewalHealthy: Date.parse(token.expiresAt) - Date.now() > ALERT_WINDOW_MS };
}

/** Private scheduled renewal, independent of website traffic. */
export async function maintainBookingAuthorization(env: SquareEnv, store: KVNamespace): Promise<void> {
  requireOAuthSecret(env);
  let token = await readBookingToken(env, store);
  let renewed = false;
  if (Date.parse(token.expiresAt) - Date.now() <= RENEW_WINDOW_MS) {
    token = await refreshBookingToken(env, store, token);
    renewed = true;
  }
  try {
    await verifyAccessToken(env, token);
  } catch (error) {
    // Recover an individually revoked access token once, not a revoked grant.
    if (renewed || !(error instanceof SquareApiError) || error.status !== 401) throw error;
    token = await refreshBookingToken(env, store, token);
    await verifyAccessToken(env, token);
  }
}

export async function getBookingAccessToken(env: SquareEnv, store: KVNamespace): Promise<string> {
  let token = await readBookingToken(env, store);
  if (Date.parse(token.expiresAt) - Date.now() <= REFRESH_WINDOW_MS) {
    token = await refreshBookingToken(env, store, token);
  }
  return token.accessToken;
}
