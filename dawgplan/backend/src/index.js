import { lookupProfessors } from "./professor-service.js";

const LOOKUP_PATH = "/api/professors/lookup";
const DEFAULT_CORS_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:8787",
  "chrome-extension://*",
];

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};

export async function handleRequest(request, env = {}) {
  const origin = request.headers.get("Origin");
  const corsHeaders = makeCorsHeaders(origin, env.CORS_ALLOWED_ORIGINS);

  if (origin && !isAllowedOrigin(origin, env.CORS_ALLOWED_ORIGINS)) {
    return jsonResponse({ error: "origin_not_allowed" }, 403, corsHeaders);
  }

  if (request.method === "OPTIONS") {
    corsHeaders.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    corsHeaders.set("Access-Control-Allow-Headers", "Content-Type");
    corsHeaders.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(request.url);
  if (url.pathname !== LOOKUP_PATH) {
    return jsonResponse({ error: "not_found" }, 404, corsHeaders);
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, corsHeaders);
  }
  if (!request.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "content_type_must_be_json" }, 415, corsHeaders);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "invalid_json" }, 400, corsHeaders);
  }

  const validationError = validateNames(body?.names);
  if (validationError) {
    return jsonResponse({ error: "invalid_request", message: validationError }, 400, corsHeaders);
  }

  try {
    const results = await lookupProfessors(body.names, {
      cache: env.PROFESSOR_CACHE,
      logger: env.LOGGER ?? console,
    });
    return jsonResponse({ results }, 200, corsHeaders);
  } catch (error) {
    (env.LOGGER ?? console).error("Professor lookup failed", error);
    return jsonResponse({ error: "internal_error" }, 500, corsHeaders);
  }
}

export function validateNames(names) {
  if (!Array.isArray(names) || names.length < 1 || names.length > 50) {
    return "names must contain between 1 and 50 entries";
  }
  if (names.some((name) => typeof name !== "string" || !name.trim() || name.length > 100)) {
    return "each name must be a non-blank string of at most 100 characters";
  }
  return null;
}

function makeCorsHeaders(origin, configuredOrigins) {
  const headers = new Headers({ Vary: "Origin" });
  if (origin && isAllowedOrigin(origin, configuredOrigins)) {
    headers.set("Access-Control-Allow-Origin", origin);
  }
  return headers;
}

function isAllowedOrigin(origin, configuredOrigins) {
  const origins = configuredOrigins
    ? configuredOrigins.split(",").map((value) => value.trim()).filter(Boolean)
    : DEFAULT_CORS_ORIGINS;
  return origins.some((pattern) => (
    pattern.endsWith("*")
      ? origin.startsWith(pattern.slice(0, -1))
      : origin === pattern
  ));
}

function jsonResponse(payload, status, headers) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(payload), { status, headers: responseHeaders });
}
