import assert from "node:assert/strict";
import test from "node:test";

import {
  FOUND_TTL_SECONDS,
  lookupProfessors,
  NOT_FOUND_TTL_SECONDS,
} from "../src/professor-service.js";
import { findByNormalizedName } from "../src/seed-data-source.js";

function memoryCache() {
  const values = new Map();
  const writes = [];
  return {
    values,
    writes,
    async get(key) {
      return values.get(key) ?? null;
    },
    async put(key, value, options) {
      values.set(key, value);
      writes.push({ key, value: JSON.parse(value), options });
    },
  };
}

function silentLogger() {
  return { info() {}, warn() {}, error() {} };
}

test("deduplicates equivalent names and preserves result order", async () => {
  const cache = memoryCache();
  const results = await lookupProfessors(
    ["Ada Example", "Unknown Person", "Example, Ada", "  UNKNOWN   PERSON "],
    { cache, logger: silentLogger() },
  );

  assert.deepEqual(results.map(({ name }) => name), [
    "Ada Example",
    "Unknown Person",
    "Ada Example",
    "UNKNOWN PERSON",
  ]);
  assert.deepEqual(results.map(({ found }) => found), [true, false, true, false]);
  assert.equal(cache.writes.length, 2);
  assert.equal(cache.writes[0].options.expirationTtl, FOUND_TTL_SECONDS);
  assert.equal(cache.writes[1].options.expirationTtl, NOT_FOUND_TTL_SECONDS);
});

test("returns a cache hit without reading the data source", async () => {
  const cache = memoryCache();
  const firstResult = await lookupProfessors(["Ada Example"], { cache, logger: silentLogger() });
  const secondResult = await lookupProfessors(["Example, Ada"], {
    cache,
    logger: silentLogger(),
    dataSource() {
      assert.fail("cache hit should skip the data source");
    },
  });

  assert.equal(firstResult[0].found, true);
  assert.equal(secondResult[0].name, "Ada Example");
  assert.equal(cache.writes.length, 1);
});

test("fails open when cache reads and writes throw", async () => {
  const logger = { info() {}, warn() {}, error() {} };
  let warnings = 0;
  logger.warn = () => { warnings += 1; };
  const cache = {
    async get() { throw new Error("KV unavailable"); },
    async put() { throw new Error("KV unavailable"); },
  };

  const [result] = await lookupProfessors(["Ada Example"], { cache, logger });

  assert.equal(result.found, true);
  assert.equal(warnings, 2);
});

test("does not choose between ambiguous seed records or invent ratings", () => {
  const ambiguous = findByNormalizedName("jordan sample");
  const sample = findByNormalizedName("ada example");

  assert.equal(ambiguous.found, false);
  assert.equal(ambiguous.ambiguous, true);
  assert.equal(ambiguous.department, null);
  assert.equal(sample.found, true);
  assert.equal(sample.rating, null);
  assert.equal(sample.profileUrl, null);
});
