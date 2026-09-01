/**
 * Square webhook signature verification.
 * Square signs base64( HMAC-SHA256( key = signatureKey, msg = notificationUrl + rawBody ) )
 * and sends it in the x-square-hmacsha256-signature header.
 */

export async function verifySquareWebhook(args: {
  signatureHeader: string | null;
  signatureKey: string;
  notificationUrl: string;
  rawBody: string;
}): Promise<boolean> {
  const { signatureHeader, signatureKey, notificationUrl, rawBody } = args;
  if (!signatureHeader) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signatureKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signed = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(notificationUrl + rawBody)
  );

  const expected = btoa(String.fromCharCode(...new Uint8Array(signed)));
  // Constant-time-ish compare (both sides are base64 HMACs, same length when valid)
  if (expected.length !== signatureHeader.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signatureHeader.charCodeAt(i);
  }
  return diff === 0;
}

const contentEvents = new Set(["catalog.version.updated", "location.updated"]);

export function shouldRefreshSquareContent(eventType: string): boolean {
  return contentEvents.has(eventType);
}

export async function triggerSquareContentRefresh(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "POST", signal: AbortSignal.timeout(10_000) });
    return response.ok;
  } catch {
    return false;
  }
}
