import assert from "node:assert/strict";
import test from "node:test";

import { canonicalJson, sha256 } from "../src/canonical";

test("canonical JSON recursively sorts object keys and keeps array order", () => {
  const value = { z: { b: 2, a: 1 }, a: [{ d: 4, c: 3 }] };
  assert.equal(
    canonicalJson(value),
    '{\n  "a": [\n    {\n      "c": 3,\n      "d": 4\n    }\n  ],\n  "z": {\n    "a": 1,\n    "b": 2\n  }\n}\n',
  );
  assert.equal(sha256(value), sha256({ a: [{ c: 3, d: 4 }], z: { a: 1, b: 2 } }));
});

test("canonical JSON rejects non-finite numbers", () => {
  assert.throws(() => canonicalJson({ value: Number.NaN }), /non-finite/);
});
