import assert from "node:assert/strict";
import test from "node:test";

import {
  generateProfessorSummary,
  invalidateSummaryCache,
  listPublicReviews,
  MINIMUM_SUMMARY_REVIEWS,
  moderateReview,
  reportReview,
} from "../src/review-service.js";
import { MemoryD1 } from "./helpers/memory-d1.js";

const professorId = "prof-verified-1";

function makeReview(id, { status = "published", flagged = 0, created_at } = {}) {
  return {
    id,
    professor_id: professorId,
    teaching_rating: 4,
    grading_rating: 3,
    difficulty_rating: 2,
    hours_per_week: 6,
    comment: `Course feedback ${id}`,
    status,
    flagged,
    created_at: created_at ?? `2026-01-0${id.slice(-1)}T00:00:00.000Z`,
  };
}

function cache() {
  const values = new Map();
  return {
    values,
    async get(key) { return values.get(key) ?? null; },
    async put(key, value) { values.set(key, value); },
    async delete(key) { values.delete(key); },
  };
}

test("public results and aggregates exclude pending, hidden, and flagged reviews", async () => {
  const db = new MemoryD1();
  db.reviews.set("review-1", makeReview("review-1"));
  db.reviews.set("review-2", makeReview("review-2", { status: "pending" }));
  db.reviews.set("review-3", makeReview("review-3", { flagged: 1 }));
  db.reviews.set("review-4", makeReview("review-4", { status: "hidden" }));

  const result = await listPublicReviews(db, professorId, { limit: 20, offset: 0 });

  assert.equal(result.reviewCount, 1);
  assert.equal(result.averages, null);
  assert.deepEqual(result.reviews.map(({ id }) => id), ["review-1"]);
});

test("a report flags without deleting and removes a review from public results", async () => {
  const db = new MemoryD1();
  db.reviews.set("review-1", makeReview("review-1"));
  const reported = await reportReview(db, "review-1", "hateful");

  assert.deepEqual(reported, { professorId, oldVersion: 0 });
  assert.equal(db.reviews.get("review-1").flagged, 1);
  assert.equal(db.reviews.has("review-1"), true);
  assert.equal((await listPublicReviews(db, professorId, { limit: 20, offset: 0 })).reviewCount, 0);
  assert.equal(db.reports.size, 1);
});

test("unpublished reviews cannot be reported", async () => {
  const db = new MemoryD1();
  db.reviews.set("review-1", makeReview("review-1", { status: "pending" }));
  assert.equal(await reportReview(db, "review-1", "abusive"), false);
  assert.equal(db.reports.size, 0);
});

test("AI summary threshold is three eligible reviews, not two", async () => {
  assert.equal(MINIMUM_SUMMARY_REVIEWS, 3);
  const db = new MemoryD1();
  const cacheStore = cache();
  let calls = 0;
  const ai = {
    async run(model) {
      calls += 1;
      return { response: model.includes("llama-guard") ? "safe" : "Students describe clear lectures." };
    },
  };
  const professor = { id: professorId, review_version: 0 };

  db.reviews.set("review-1", makeReview("review-1"));
  db.reviews.set("review-2", makeReview("review-2"));
  const twoReviewResult = await generateProfessorSummary({
    db, cache: cacheStore, ai, professor,
  });
  assert.equal(twoReviewResult.available, false);
  assert.equal(twoReviewResult.message, "Not enough approved reviews.");
  assert.equal(calls, 0);

  db.reviews.set("review-3", makeReview("review-3"));
  const threeReviewResult = await generateProfessorSummary({
    db, cache: cacheStore, ai, professor,
  });
  assert.equal(threeReviewResult.available, true);
  assert.equal(threeReviewResult.reviewCount, 3);
  assert.deepEqual(threeReviewResult.dateRange, {
    from: "2026-01-01T00:00:00.000Z",
    to: "2026-01-03T00:00:00.000Z",
  });
  assert.equal(calls, 2);
});

test("summary cache uses moderation version and deletes the old entry", async () => {
  const db = new MemoryD1();
  const cacheStore = cache();
  for (let index = 1; index <= 3; index += 1) {
    db.reviews.set(`review-${index}`, makeReview(`review-${index}`));
  }
  const generated = await generateProfessorSummary({
    db,
    cache: cacheStore,
    ai: { async run(model) {
      return { response: model.includes("llama-guard") ? "safe" : "Neutral course feedback." };
    } },
    professor: { id: professorId, review_version: 0 },
  });
  assert.equal(generated.available, true);
  assert.equal(cacheStore.values.has(`summary:${professorId}:v0`), true);

  const result = await moderateReview(db, "review-1", "hide", "Needs review");
  await invalidateSummaryCache(cacheStore, result.professorId, result.oldVersion);
  assert.equal(cacheStore.values.has(`summary:${professorId}:v0`), false);
  assert.equal(db.professors.get(professorId).review_version, 1);
  assert.equal((await listPublicReviews(db, professorId, { limit: 20, offset: 0 })).reviewCount, 2);
});

test("flagged reviews are absent from AI input", async () => {
  const db = new MemoryD1();
  db.reviews.set("review-1", makeReview("review-1"));
  db.reviews.set("review-2", makeReview("review-2"));
  db.reviews.set("review-3", makeReview("review-3"));
  db.reviews.set("review-4", makeReview("review-4", { flagged: 1 }));
  let prompt;
  await generateProfessorSummary({
    db,
    cache: null,
    ai: { async run(model, input) {
      if (!model.includes("llama-guard")) {
        prompt = input.messages[1].content;
        return { response: "Neutral course feedback." };
      }
      return { response: "safe" };
    } },
    professor: { id: professorId, review_version: 0 },
  });
  assert.equal(prompt.includes("review-4"), false);
  assert.equal(JSON.parse(prompt).reviewCount, 3);
});

test("does not cache or return an AI summary that fails safety screening", async () => {
  const db = new MemoryD1();
  const cacheStore = cache();
  for (let index = 1; index <= 3; index += 1) {
    db.reviews.set(`review-${index}`, makeReview(`review-${index}`));
  }
  await assert.rejects(() => generateProfessorSummary({
    db,
    cache: cacheStore,
    ai: { async run(model) {
      return {
        response: model.includes("llama-guard") ? "unsafe\nS10" : "blocked unsafe summary",
      };
    } },
    professor: { id: professorId, review_version: 0 },
  }));
  assert.equal(cacheStore.values.size, 0);
});
