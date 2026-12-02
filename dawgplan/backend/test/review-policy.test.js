import assert from "node:assert/strict";
import test from "node:test";

import { classifyReviewText } from "../src/ai-safety.js";
import { validateReport, validateReviewSubmission } from "../src/review-policy.js";
import { checkRateLimit, verifyTurnstile } from "../src/turnstile.js";

const validSubmission = {
  professorId: "prof-verified-1",
  teachingRating: 1,
  gradingRating: 1,
  difficultyRating: 1,
  hoursPerWeek: 0,
  firsthandAttestation: true,
};

test("accepts every rating and workload boundary as integers", () => {
  for (const rating of [1, 5]) {
    const validated = validateReviewSubmission({
      ...validSubmission,
      teachingRating: rating,
      gradingRating: rating,
      difficultyRating: rating,
    });
    assert.ok(validated.value);
  }
  for (const hoursPerWeek of [0, 20]) {
    assert.ok(validateReviewSubmission({ ...validSubmission, hoursPerWeek }).value);
  }
});

test("rejects ratings outside their ranges and non-integers", () => {
  for (const [field, values] of [
    ["teachingRating", [0, 6, 1.5, "5"]],
    ["gradingRating", [0, 6, 2.2]],
    ["difficultyRating", [0, 6, 3.1]],
    ["hoursPerWeek", [-1, 21, 0.5, "20"]],
  ]) {
    for (const value of values) {
      assert.equal(
        validateReviewSubmission({ ...validSubmission, [field]: value }).error,
        "invalid_ratings",
      );
    }
  }
});

test("requires a valid registered-style ID and firsthand attestation", () => {
  for (const professorId of ["", " arbitrary name ", "../prof", "x".repeat(129), null]) {
    assert.equal(
      validateReviewSubmission({ ...validSubmission, professorId }).error,
      "invalid_professor_id",
    );
  }
  assert.equal(
    validateReviewSubmission({ ...validSubmission, firsthandAttestation: false }).error,
    "firsthand_attestation_required",
  );
});

test("limits comments and rejects personal information, links, and control characters", () => {
  assert.equal(
    validateReviewSubmission({ ...validSubmission, comment: "x".repeat(2001) }).error,
    "invalid_comment",
  );
  for (const comment of [
    "Contact student@example.edu",
    "Call me at 206-555-0142",
    "See https://example.com",
  ]) {
    assert.equal(
      validateReviewSubmission({ ...validSubmission, comment }).error,
      "personal_information_or_links_not_allowed",
    );
  }
  assert.equal(
    validateReviewSubmission({ ...validSubmission, comment: "  " }).value.comment,
    "",
  );
  assert.equal(
    validateReviewSubmission({ ...validSubmission, comment: "A\u0000comment" }).error,
    "invalid_comment",
  );
});

test("accepts only known report reason categories", () => {
  for (const reason of ["abusive", "hateful", "personal_information", "misleading", "other"]) {
    assert.equal(validateReport({ reason }).value.reason, reason);
  }
  assert.equal(validateReport({ reason: "freeform" }).error, "invalid_report_reason");
});

test("fails closed when the language classifier blocks or cannot classify text", async () => {
  const resultFor = (response) => ({ run: async () => ({ response }) });
  assert.equal(await classifyReviewText(resultFor("safe"), "Clear course feedback"), "safe");
  assert.equal(await classifyReviewText(resultFor("unsafe\nS10"), "Hateful text"), "unsafe");
  assert.equal(await classifyReviewText(resultFor("maybe"), "Unclear text"), "unavailable");
  assert.equal(await classifyReviewText(null, "Comment"), "unavailable");
  assert.equal(await classifyReviewText(null, ""), "safe");
});

test("Turnstile validation is fail-closed and does not send an IP address", async () => {
  assert.equal(await verifyTurnstile("token", "", async () => assert.fail()), null);
  assert.equal(await verifyTurnstile("", "secret", async () => assert.fail()), false);
  let submitted;
  const result = await verifyTurnstile("token", "secret", async (_url, options) => {
    submitted = JSON.parse(options.body);
    return Response.json({ success: true });
  });
  assert.equal(result, true);
  assert.deepEqual(submitted, { secret: "secret", response: "token" });
});

test("rate limiting hashes the transient client key and fails closed", async () => {
  let key;
  const allowed = await checkRateLimit(new Request("https://example.test", {
    headers: { "CF-Connecting-IP": "203.0.113.1" },
  }), {
    async limit(input) {
      key = input.key;
      return { success: true };
    },
  }, "review");
  assert.equal(allowed, true);
  assert.equal(typeof key, "string");
  assert.equal(key.includes("203.0.113.1"), false);
  assert.equal(await checkRateLimit(new Request("https://example.test"), null, "review"), null);
  assert.equal(await checkRateLimit(new Request("https://example.test"), {
    async limit() { return { success: false }; },
  }, "review"), false);
});
