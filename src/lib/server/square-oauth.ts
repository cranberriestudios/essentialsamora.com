import { ConfigurationError, squareBaseUrl, type SquareEnv } from "./env";
import { SquareApiError, type SquareErrorBody } from "./square";

const TOKEN_KEY = "booking-token";
const STATE_PREFIX = "oauth-state:";
const REFRESH_WINDOW_MS = 24 * 60 * 60_000;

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

export async function getBookingAccessToken(env: SquareEnv, store: KVNamespace): Promise<string> {
  let token = await store.get<OAuthToken>(TOKEN_KEY, "json");
  if (!token || token.merchantId !== env.SQUARE_MERCHANT_ID) {
    throw new ConfigurationError("Square booking OAuth is not authorized");
  }

  if (new Date(token.expiresAt).getTime() - Date.now() <= REFRESH_WINDOW_MS) {
    token = await obtainToken(env, {
      grant_type: "refresh_token",
      refresh_token: token.refreshToken,
      scopes: ["APPOINTMENTS_WRITE"],
    });
    await store.put(TOKEN_KEY, JSON.stringify(token));
  }
  return token.accessToken;
}
