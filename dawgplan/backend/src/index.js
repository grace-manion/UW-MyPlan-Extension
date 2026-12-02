import { classifyReviewText } from "./ai-safety.js";
import { lookupProfessors } from "./professor-service.js";
import {
  createReview,
  findProfessor,
  findProfessorsByName,
  generateProfessorSummary,
  getModerationQueue,
  invalidateSummaryCache,
  listPublicReviews,
  moderateReview,
  reportReview,
} from "./review-service.js";
import { findByNormalizedName } from "./seed-data-source.js";
import { validateReport, validateReviewSubmission } from "./review-policy.js";
import { checkRateLimit, verifyTurnstile } from "./turnstile.js";

const LOOKUP_PATH = "/api/professors/lookup";
const DEFAULT_CORS_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:8787",
  "chrome-extension://*",
];
const PROFESSOR_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const REVIEW_ID_PATTERN = /^[0-9a-f-]{36}$/i;

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};

export async function handleRequest(request, env = {}) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  const corsHeaders = makeCorsHeaders(origin, env.CORS_ALLOWED_ORIGINS);

  if (origin && origin !== url.origin && !isAllowedOrigin(origin, env.CORS_ALLOWED_ORIGINS)) {
    return jsonResponse({ error: "origin_not_allowed" }, 403, corsHeaders);
  }
  if (request.method === "OPTIONS") {
    corsHeaders.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    corsHeaders.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    corsHeaders.set("Access-Control-Max-Age", "600");
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (url.pathname === LOOKUP_PATH) {
    return handleLookup(request, env, corsHeaders);
  }
  if (url.pathname === "/api/review-config" && request.method === "GET") {
    return jsonResponse({
      turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null,
    }, 200, corsHeaders);
  }
  if (url.pathname === "/api/reviews" && request.method === "POST") {
    return handleReviewSubmission(request, env, corsHeaders);
  }

  const professorMatch = url.pathname.match(/^\/api\/professors\/([^/]+)(?:\/(reviews|summary))?$/);
  if (professorMatch) {
    const professorId = decodePathPart(professorMatch[1]);
    if (!professorId || !PROFESSOR_ID_PATTERN.test(professorId)) {
      return jsonResponse({ error: "invalid_professor_id" }, 400, corsHeaders);
    }
    if (professorMatch[2] === "reviews" && request.method === "GET") {
      return handlePublicReviews(url, professorId, env, corsHeaders);
    }
    if (professorMatch[2] === "summary" && request.method === "GET") {
      return handleProfessorSummary(professorId, env, corsHeaders);
    }
    if (!professorMatch[2] && request.method === "GET") {
      return handleProfessorProfile(professorId, env, corsHeaders);
    }
    return jsonResponse({ error: "method_not_allowed" }, 405, corsHeaders);
  }

  const reportMatch = url.pathname.match(/^\/api\/reviews\/([^/]+)\/report$/);
  if (reportMatch) {
    if (request.method !== "POST") {
      return jsonResponse({ error: "method_not_allowed" }, 405, corsHeaders);
    }
    const reviewId = decodePathPart(reportMatch[1]);
    if (!reviewId || !REVIEW_ID_PATTERN.test(reviewId)) {
      return jsonResponse({ error: "invalid_review_id" }, 400, corsHeaders);
    }
    return handleReviewReport(request, reviewId, env, corsHeaders);
  }

  if (url.pathname === "/api/admin/reviews") {
    if (request.method !== "GET") {
      return jsonResponse({ error: "method_not_allowed" }, 405, corsHeaders);
    }
    return handleModerationQueue(request, url, env, corsHeaders);
  }
  const moderationMatch = url.pathname.match(/^\/api\/admin\/reviews\/([^/]+)\/moderation$/);
  if (moderationMatch) {
    if (request.method !== "POST") {
      return jsonResponse({ error: "method_not_allowed" }, 405, corsHeaders);
    }
    const reviewId = decodePathPart(moderationMatch[1]);
    if (!reviewId || !REVIEW_ID_PATTERN.test(reviewId)) {
      return jsonResponse({ error: "invalid_review_id" }, 400, corsHeaders);
    }
    return handleModerationAction(request, reviewId, env, corsHeaders);
  }

  return jsonResponse({ error: "not_found" }, 404, corsHeaders);
}

async function handleLookup(request, env, headers) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405, headers);
  }
  const bodyResult = await readJsonBody(request);
  if (bodyResult.error) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status, headers);
  }
  const validationError = validateNames(bodyResult.value?.names);
  if (validationError) {
    return jsonResponse({ error: "invalid_request", message: validationError }, 400, headers);
  }

  try {
    const results = await lookupProfessors(bodyResult.value.names, {
      cache: env.PROFESSOR_CACHE,
      dataSource: (key, name) => lookupFromDataStore(env.DB, key, name),
      logger: env.LOGGER ?? console,
    });
    return jsonResponse({ results }, 200, headers);
  } catch {
    (env.LOGGER ?? console).error("Professor lookup failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

async function handleReviewSubmission(request, env, headers) {
  if (!isJsonRequest(request)) {
    return jsonResponse({ error: "content_type_must_be_json" }, 415, headers);
  }
  const bodyResult = await readJsonBody(request);
  if (bodyResult.error) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status, headers);
  }
  const validation = validateReviewSubmission(bodyResult.value);
  if (validation.error) {
    return jsonResponse({ error: validation.error }, 400, headers);
  }
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }

  try {
    const professor = await findProfessor(env.DB, validation.value.professorId);
    if (!professor) {
      return jsonResponse({ error: "professor_not_found" }, 404, headers);
    }
    const rateLimit = await checkRateLimit(request, env.REVIEW_RATE_LIMITER, "review");
    if (rateLimit !== true) {
      return jsonResponse(
        { error: rateLimit === null ? "rate_limiting_unavailable" : "rate_limited" },
        rateLimit === null ? 503 : 429,
        headers,
      );
    }
    const turnstile = await verifyTurnstile(
      bodyResult.value.turnstileToken,
      env.TURNSTILE_SECRET_KEY,
      env.FETCH ?? fetch,
    );
    if (turnstile !== true) {
      return jsonResponse(
        { error: turnstile === null ? "turnstile_unavailable" : "turnstile_failed" },
        turnstile === null ? 503 : 403,
        headers,
      );
    }
    const moderation = await classifyReviewText(env.AI, validation.value.comment);
    if (moderation === "unsafe") {
      return jsonResponse({ error: "comment_not_allowed" }, 422, headers);
    }
    if (moderation !== "safe") {
      return jsonResponse({ error: "content_moderation_unavailable" }, 503, headers);
    }

    const review = await createReview(env.DB, validation.value);
    return jsonResponse({
      reviewId: review.id,
      status: review.status,
      message: "Review submitted for moderation; it is not public yet.",
    }, 201, headers);
  } catch {
    (env.LOGGER ?? console).error("Review submission failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

async function handleProfessorProfile(professorId, env, headers) {
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }
  try {
    const professor = await findProfessor(env.DB, professorId);
    if (!professor) {
      return jsonResponse({ error: "professor_not_found" }, 404, headers);
    }
    return jsonResponse({
      id: professor.id,
      name: professor.name,
      department: professor.department,
    }, 200, headers);
  } catch {
    (env.LOGGER ?? console).error("Professor profile lookup failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

async function handlePublicReviews(url, professorId, env, headers) {
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }
  const limit = parseBoundedInteger(url.searchParams.get("limit"), 20, 1, 50);
  const offset = parseBoundedInteger(url.searchParams.get("offset"), 0, 0, 1000);
  if (limit === null || offset === null) {
    return jsonResponse({ error: "invalid_pagination" }, 400, headers);
  }
  try {
    if (!await findProfessor(env.DB, professorId)) {
      return jsonResponse({ error: "professor_not_found" }, 404, headers);
    }
    const result = await listPublicReviews(env.DB, professorId, { limit, offset });
    return jsonResponse({
      ...result,
      summary: result.reviewCount >= 3
        ? undefined
        : "Not enough approved reviews.",
    }, 200, headers);
  } catch {
    (env.LOGGER ?? console).error("Public review lookup failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

async function handleProfessorSummary(professorId, env, headers) {
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }
  try {
    const professor = await findProfessor(env.DB, professorId);
    if (!professor) {
      return jsonResponse({ error: "professor_not_found" }, 404, headers);
    }
    const summary = await generateProfessorSummary({
      db: env.DB,
      cache: env.SUMMARY_CACHE,
      ai: env.AI,
      professor,
    });
    return jsonResponse(summary, 200, headers);
  } catch {
    (env.LOGGER ?? console).error("Professor summary generation failed");
    return jsonResponse({ error: "summary_unavailable" }, 503, headers);
  }
}

async function handleReviewReport(request, reviewId, env, headers) {
  if (!isJsonRequest(request)) {
    return jsonResponse({ error: "content_type_must_be_json" }, 415, headers);
  }
  const bodyResult = await readJsonBody(request);
  if (bodyResult.error) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status, headers);
  }
  const validation = validateReport(bodyResult.value);
  if (validation.error) {
    return jsonResponse({ error: validation.error }, 400, headers);
  }
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }
  try {
    const rateLimit = await checkRateLimit(request, env.REPORT_RATE_LIMITER, "report");
    if (rateLimit !== true) {
      return jsonResponse(
        { error: rateLimit === null ? "rate_limiting_unavailable" : "rate_limited" },
        rateLimit === null ? 503 : 429,
        headers,
      );
    }
    const turnstile = await verifyTurnstile(
      bodyResult.value.turnstileToken,
      env.TURNSTILE_SECRET_KEY,
      env.FETCH ?? fetch,
    );
    if (turnstile !== true) {
      return jsonResponse(
        { error: turnstile === null ? "turnstile_unavailable" : "turnstile_failed" },
        turnstile === null ? 503 : 403,
        headers,
      );
    }
    const result = await reportReview(env.DB, reviewId, validation.value.reason);
    if (!result) {
      return jsonResponse({ error: "review_not_reportable" }, 404, headers);
    }
    await invalidateSummaryCache(env.SUMMARY_CACHE, result.professorId, result.oldVersion);
    return jsonResponse({
      status: "flagged",
      message: "The review is hidden while it is queued for moderation.",
    }, 202, headers);
  } catch {
    (env.LOGGER ?? console).error("Review report failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

async function handleModerationQueue(request, url, env, headers) {
  if (!isAdminTokenConfigured(env.ADMIN_API_TOKEN)) {
    return jsonResponse({ error: "moderation_unavailable" }, 503, headers);
  }
  if (!isAuthorized(request, env.ADMIN_API_TOKEN)) {
    return jsonResponse({ error: "unauthorized" }, 401, headers);
  }
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }
  const status = url.searchParams.get("status") ?? "pending";
  const limit = parseBoundedInteger(url.searchParams.get("limit"), 50, 1, 100);
  if (!["pending", "flagged"].includes(status) || limit === null) {
    return jsonResponse({ error: "invalid_moderation_queue" }, 400, headers);
  }
  try {
    return jsonResponse({ reviews: await getModerationQueue(env.DB, status, limit) }, 200, headers);
  } catch {
    (env.LOGGER ?? console).error("Moderation queue lookup failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

async function handleModerationAction(request, reviewId, env, headers) {
  if (!isAdminTokenConfigured(env.ADMIN_API_TOKEN)) {
    return jsonResponse({ error: "moderation_unavailable" }, 503, headers);
  }
  if (!isAuthorized(request, env.ADMIN_API_TOKEN)) {
    return jsonResponse({ error: "unauthorized" }, 401, headers);
  }
  if (!isJsonRequest(request)) {
    return jsonResponse({ error: "content_type_must_be_json" }, 415, headers);
  }
  const bodyResult = await readJsonBody(request);
  if (bodyResult.error) {
    return jsonResponse({ error: bodyResult.error }, bodyResult.status, headers);
  }
  const { action, note = "" } = bodyResult.value ?? {};
  if (!["approve", "hide", "restore", "reject"].includes(action)) {
    return jsonResponse({ error: "invalid_moderation_action" }, 400, headers);
  }
  if (typeof note !== "string" || note.length > 500) {
    return jsonResponse({ error: "invalid_moderation_note" }, 400, headers);
  }
  if (!env.DB) {
    return jsonResponse({ error: "review_storage_unavailable" }, 503, headers);
  }
  try {
    const result = await moderateReview(env.DB, reviewId, action, note);
    if (result === false) {
      return jsonResponse({ error: "review_not_found" }, 404, headers);
    }
    if (result === null) {
      return jsonResponse({ error: "invalid_moderation_action" }, 400, headers);
    }
    await invalidateSummaryCache(env.SUMMARY_CACHE, result.professorId, result.oldVersion);
    return jsonResponse({ status: action }, 200, headers);
  } catch {
    (env.LOGGER ?? console).error("Review moderation failed");
    return jsonResponse({ error: "internal_error" }, 500, headers);
  }
}

function isAuthorized(request, token) {
  if (!token) {
    return false;
  }
  const authorization = request.headers.get("Authorization") ?? "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  const expectedBytes = new TextEncoder().encode(token);
  const suppliedBytes = new TextEncoder().encode(supplied);
  let difference = expectedBytes.length ^ suppliedBytes.length;
  const length = Math.max(expectedBytes.length, suppliedBytes.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (expectedBytes[index] ?? 0) ^ (suppliedBytes[index] ?? 0);
  }
  return difference === 0;
}

function isAdminTokenConfigured(token) {
  return typeof token === "string" && new TextEncoder().encode(token).length >= 32;
}

async function readJsonBody(request) {
  if (!isJsonRequest(request)) {
    return { error: "content_type_must_be_json", status: 415 };
  }
  const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
  if (declaredLength > 12000) {
    return { error: "request_too_large", status: 413 };
  }
  try {
    if (!request.body) {
      return { error: "invalid_json", status: 400 };
    }
    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > 12000) {
        await reader.cancel();
        return { error: "request_too_large", status: 413 };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { error: "invalid_json", status: 400 };
  }
}

function isJsonRequest(request) {
  return Boolean(request.headers.get("Content-Type")?.toLowerCase().includes("application/json"));
}

function parseBoundedInteger(raw, defaultValue, min, max) {
  if (raw === null) {
    return defaultValue;
  }
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : null;
}

function decodePathPart(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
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

async function lookupFromDataStore(db, key, requestedName) {
  const registered = await findProfessorsByName(db, key);
  if (registered.length > 1) {
    return {
      name: requestedName,
      found: false,
      ambiguous: true,
      rating: null,
      ratingCount: 0,
      department: null,
      profileUrl: null,
      professorId: null,
      demo: false,
    };
  }
  if (registered.length === 1) {
    const professor = registered[0];
    return {
      name: professor.name,
      found: true,
      ambiguous: false,
      rating: null,
      ratingCount: 0,
      department: professor.department,
      profileUrl: null,
      professorId: professor.id,
      demo: false,
    };
  }

  return { ...findByNormalizedName(key, requestedName), professorId: null, demo: true };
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
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(payload), { status, headers: responseHeaders });
}
