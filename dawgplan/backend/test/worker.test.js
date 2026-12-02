import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.js";
import { MemoryD1 } from "./helpers/memory-d1.js";

const API_URL = "https://dawgplan-api.test/api/professors/lookup";
const BASE_URL = "https://dawgplan-api.test";
const EXTENSION_ORIGIN = "chrome-extension://test-extension-id";
const REVIEW_ID = "00000000-0000-4000-8000-000000000001";

function request(body, {
  origin = EXTENSION_ORIGIN,
  method = "POST",
  headers = {},
  path = "/api/professors/lookup",
} = {}) {
  return new Request(`${BASE_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { Origin: origin } : {}),
      ...(method === "POST" ? { "CF-Connecting-IP": "203.0.113.1" } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function environment(overrides = {}) {
  return {
    CORS_ALLOWED_ORIGINS: `${EXTENSION_ORIGIN},http://localhost:8787`,
    LOGGER: { info() {}, warn() {}, error() {} },
    FETCH: async () => Response.json({ success: true }),
    TURNSTILE_SECRET_KEY: "test-secret",
    REVIEW_RATE_LIMITER: { async limit() { return { success: true }; } },
    REPORT_RATE_LIMITER: { async limit() { return { success: true }; } },
    AI: {
      async run(model, input) {
        if (model.includes("llama-guard")) {
          return { response: input.messages.at(-1).content.includes("block this") ? "unsafe\nS10" : "safe" };
        }
        return { response: "Students describe clear explanations and steady workload." };
      },
    },
    ...overrides,
  };
}

function validReview(overrides = {}) {
  return {
    professorId: "prof-verified-1",
    teachingRating: 1,
    gradingRating: 1,
    difficultyRating: 1,
    hoursPerWeek: 0,
    firsthandAttestation: true,
    comment: "",
    turnstileToken: "passed-token",
    ...overrides,
  };
}

test("serves ordered found, missing, and ambiguous results with CORS", async () => {
  const response = await worker.fetch(
    request({ names: ["Example, Ada", "Unknown Person", "Jordan Sample"] }),
    environment(),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), EXTENSION_ORIGIN);
  assert.deepEqual(payload.results.map(({ name }) => name), [
    "Ada Example",
    "Unknown Person",
    "Jordan Sample",
  ]);
  assert.deepEqual(payload.results.map(({ found, ambiguous }) => [found, ambiguous]), [
    [true, false],
    [false, false],
    [false, true],
  ]);
  assert.equal(payload.results[0].demo, true);
  assert.equal(payload.results[0].professorId, null);
});

test("returns a stable ID only for a curated D1 instructor", async () => {
  const response = await worker.fetch(
    request({ names: ["Verified Instructor"] }),
    environment({ DB: new MemoryD1() }),
  );
  const [result] = (await response.json()).results;

  assert.equal(response.status, 200);
  assert.equal(result.found, true);
  assert.equal(result.demo, false);
  assert.equal(result.professorId, "prof-verified-1");
});

test("does not select a reviewable ID when curated names are ambiguous", async () => {
  const db = new MemoryD1();
  db.professors.set("prof-verified-2", {
    id: "prof-verified-2",
    name: "Verified Instructor",
    normalized_name: "verified instructor",
    department: "Mathematics",
    active: 1,
    review_version: 0,
  });
  const response = await worker.fetch(
    request({ names: ["Verified Instructor"] }),
    environment({ DB: db }),
  );
  const [result] = (await response.json()).results;
  assert.equal(result.ambiguous, true);
  assert.equal(result.professorId, null);
});

test("returns 400 for malformed or out-of-range name batches", async () => {
  for (const names of [[], Array(51).fill("Ada Example"), ["  "], ["a".repeat(101)]]) {
    const response = await worker.fetch(request({ names }), environment());
    assert.equal(response.status, 400);
  }

  const malformed = new Request(API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  });
  assert.equal((await worker.fetch(malformed, environment())).status, 400);
});

test("accepts the maximum lookup batch and name lengths", async () => {
  const name = "A".repeat(100);
  const response = await worker.fetch(
    request({ names: Array(50).fill(name) }),
    environment(),
  );
  const payload = await response.json();

  assert.equal(response.status, 200);
  assert.equal(payload.results.length, 50);
  assert.ok(payload.results.every((result) => result.name === name));
});

test("handles preflight and rejects an unconfigured origin", async () => {
  const preflight = await worker.fetch(
    new Request(API_URL, {
      method: "OPTIONS",
      headers: {
        Origin: EXTENSION_ORIGIN,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    }),
    environment(),
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), "GET, POST, OPTIONS");

  const disallowed = await worker.fetch(
    request({ names: ["Ada Example"] }, { origin: "https://untrusted.example" }),
    environment(),
  );
  assert.equal(disallowed.status, 403);
});

test("validates and stores reviews as pending only after Turnstile and language screening", async () => {
  const db = new MemoryD1();
  const response = await worker.fetch(
    request(validReview({
      teachingRating: 5,
      gradingRating: 5,
      difficultyRating: 5,
      hoursPerWeek: 20,
      comment: "The lectures were organized and course feedback was useful.",
    }), { path: "/api/reviews" }),
    environment({ DB: db }),
  );
  const payload = await response.json();

  assert.equal(response.status, 201);
  assert.equal(payload.status, "pending");
  assert.equal(db.reviews.get(payload.reviewId).status, "pending");
  assert.equal(db.reviews.get(payload.reviewId).flagged, 0);
  assert.equal(db.reviews.get(payload.reviewId).content_screening_status, "passed");
});

test("does not store unsafe, invalid, unverified, or rate-limited submissions", async () => {
  const db = new MemoryD1();
  const unsafe = await worker.fetch(
    request(validReview({ comment: "block this content" }), { path: "/api/reviews" }),
    environment({ DB: db }),
  );
  assert.equal(unsafe.status, 422);
  assert.equal((await unsafe.json()).error, "comment_not_allowed");

  const invalidRatings = await worker.fetch(
    request(validReview({ teachingRating: 6 }), { path: "/api/reviews" }),
    environment({ DB: db }),
  );
  assert.equal(invalidRatings.status, 400);
  assert.equal((await invalidRatings.json()).error, "invalid_ratings");

  const invalidProfessor = await worker.fetch(
    request(validReview({ professorId: "not-a-registered-id" }), { path: "/api/reviews" }),
    environment({ DB: db }),
  );
  assert.equal(invalidProfessor.status, 404);

  const turnstileFailed = await worker.fetch(
    request(validReview(), { path: "/api/reviews" }),
    environment({ DB: db, FETCH: async () => Response.json({ success: false }) }),
  );
  assert.equal(turnstileFailed.status, 403);

  const rateLimited = await worker.fetch(
    request(validReview(), { path: "/api/reviews" }),
    environment({ DB: db, REVIEW_RATE_LIMITER: { async limit() { return { success: false }; } } }),
  );
  assert.equal(rateLimited.status, 429);
  assert.equal(db.reviews.size, 0);
});

test("fails closed when Turnstile or automated language screening is unavailable", async () => {
  const db = new MemoryD1();
  const turnstileUnavailable = await worker.fetch(
    request(validReview(), { path: "/api/reviews" }),
    environment({ DB: db, TURNSTILE_SECRET_KEY: "" }),
  );
  assert.equal(turnstileUnavailable.status, 503);

  const moderationUnavailable = await worker.fetch(
    request(validReview({ comment: "A firsthand course comment." }), { path: "/api/reviews" }),
    environment({ DB: db, AI: null }),
  );
  assert.equal(moderationUnavailable.status, 503);
  assert.equal(db.reviews.size, 0);
});

test("keeps reviews private until approved by an authenticated moderator", async () => {
  const db = new MemoryD1();
  const adminToken = "a".repeat(64);
  const env = environment({ DB: db, ADMIN_API_TOKEN: adminToken });
  const submitted = await worker.fetch(
    request(validReview({ comment: "The class used clear examples." }), { path: "/api/reviews" }),
    env,
  );
  const { reviewId } = await submitted.json();
  const publicBefore = await worker.fetch(
    request(undefined, {
      method: "GET",
      path: "/api/professors/prof-verified-1/reviews",
    }),
    env,
  );
  assert.equal((await publicBefore.json()).reviewCount, 0);

  const unauthorizedQueue = await worker.fetch(
    request(undefined, { method: "GET", path: "/api/admin/reviews" }),
    env,
  );
  assert.equal(unauthorizedQueue.status, 401);

  const queue = await worker.fetch(
    request(undefined, {
      method: "GET",
      path: "/api/admin/reviews",
      headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env,
  );
  assert.equal((await queue.json()).reviews[0].id, reviewId);

  const approved = await worker.fetch(
    request({ action: "approve" }, {
      path: `/api/admin/reviews/${reviewId}/moderation`,
    headers: { Authorization: `Bearer ${adminToken}` },
    }),
    env,
  );
  assert.equal(approved.status, 200);

  const publicAfter = await worker.fetch(
    request(undefined, {
      method: "GET",
      path: "/api/professors/prof-verified-1/reviews",
    }),
    env,
  );
  const publicPayload = await publicAfter.json();
  assert.equal(publicPayload.reviewCount, 1);
  assert.equal(publicPayload.averages, null);
  assert.equal(publicPayload.reviews[0].comment, "The class used clear examples.");
});

test("a report immediately hides a published review without deleting it", async () => {
  const db = new MemoryD1();
  db.reviews.set(REVIEW_ID, {
    id: REVIEW_ID,
    professor_id: "prof-verified-1",
    teaching_rating: 4,
    grading_rating: 4,
    difficulty_rating: 3,
    hours_per_week: 5,
    comment: "A published course comment.",
    status: "published",
    flagged: 0,
    moderation_status: "approved",
    created_at: "2026-01-01T00:00:00.000Z",
  });
  const env = environment({ DB: db });
  const response = await worker.fetch(
    request({ reason: "hateful", turnstileToken: "passed-token" }, {
      path: `/api/reviews/${REVIEW_ID}/report`,
    }),
    env,
  );
  assert.equal(response.status, 202);
  assert.equal(db.reviews.has(REVIEW_ID), true);
  assert.equal(db.reviews.get(REVIEW_ID).flagged, 1);

  const listed = await worker.fetch(
    request(undefined, { method: "GET", path: "/api/professors/prof-verified-1/reviews" }),
    env,
  );
  assert.equal((await listed.json()).reviewCount, 0);
});

test("returns explicit API errors for invalid reports, methods, and unavailable storage", async () => {
  const invalidReason = await worker.fetch(
    request({ reason: "freeform", turnstileToken: "token" }, {
      path: `/api/reviews/${REVIEW_ID}/report`,
    }),
    environment({ DB: new MemoryD1() }),
  );
  assert.equal(invalidReason.status, 400);

  const invalidProfessorId = await worker.fetch(
    request(undefined, { method: "GET", path: "/api/professors/not%20a%20stable%20id/reviews" }),
    environment({ DB: new MemoryD1() }),
  );
  assert.equal(invalidProfessorId.status, 400);

  const missingDb = await worker.fetch(
    request({ reason: "other", turnstileToken: "token" }, {
      path: `/api/reviews/${REVIEW_ID}/report`,
    }),
    environment(),
  );
  assert.equal(missingDb.status, 503);

  const unsupportedMethod = await worker.fetch(
    request(undefined, { method: "GET", path: "/api/reviews" }),
    environment(),
  );
  assert.equal(unsupportedMethod.status, 404);
});

test("returns 404 and 405 for unsupported lookup routes and methods", async () => {
  const wrongPath = await worker.fetch(
    new Request(`${BASE_URL}/other`, { method: "GET" }),
    environment(),
  );
  const wrongMethod = await worker.fetch(
    new Request(API_URL, { method: "GET" }),
    environment(),
  );

  assert.equal(wrongPath.status, 404);
  assert.equal(wrongMethod.status, 405);
});
