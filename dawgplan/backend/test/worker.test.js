import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.js";

const API_URL = "https://dawgplan-api.test/api/professors/lookup";
const EXTENSION_ORIGIN = "chrome-extension://test-extension-id";

function request(body, { origin = EXTENSION_ORIGIN, method = "POST", headers = {} } = {}) {
  return new Request(API_URL, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { Origin: origin } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function environment(overrides = {}) {
  return {
    CORS_ALLOWED_ORIGINS: `${EXTENSION_ORIGIN},http://localhost:8787`,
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

test("accepts the maximum batch and name lengths", async () => {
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
  assert.equal(preflight.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS");

  const disallowed = await worker.fetch(
    request({ names: ["Ada Example"] }, { origin: "https://untrusted.example" }),
    environment(),
  );
  assert.equal(disallowed.status, 403);
});

test("returns 404 and 405 for unsupported routes and methods", async () => {
  const wrongPath = await worker.fetch(
    new Request("https://dawgplan-api.test/other", { method: "GET" }),
    environment(),
  );
  const wrongMethod = await worker.fetch(
    new Request(API_URL, { method: "GET" }),
    environment(),
  );

  assert.equal(wrongPath.status, 404);
  assert.equal(wrongMethod.status, 405);
});
