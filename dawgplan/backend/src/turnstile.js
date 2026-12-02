const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(token, secret, fetchImpl = fetch) {
  if (!secret) {
    return null;
  }
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) {
    return false;
  }

  try {
    const response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
    });
    if (!response.ok) {
      return null;
    }
    const result = await response.json();
    return result?.success === true;
  } catch {
    return null;
  }
}

export async function checkRateLimit(request, limiter, scope) {
  if (!limiter || typeof limiter.limit !== "function") {
    return null;
  }
  const address = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${scope}:${address}`),
  );
  const key = [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  try {
    const result = await limiter.limit({ key });
    return result?.success === true;
  } catch {
    return null;
  }
}
