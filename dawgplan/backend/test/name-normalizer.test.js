import assert from "node:assert/strict";
import test from "node:test";

import { displayName, normalizeName } from "../src/name-normalizer.js";

test("normalizes whitespace, titles, and Last, First order", () => {
  assert.equal(displayName("  Example,   Prof. Ada  "), "Ada Example");
});

test("lookup keys ignore case and diacritics", () => {
  assert.equal(normalizeName("José García"), normalizeName("  GARCÍA, Jose "));
});
