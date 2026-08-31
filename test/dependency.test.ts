import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import test from "node:test";

import { VALIDATOR_IDENTITY } from "../src/model";

test("reported upstream version matches the exact dependency pin", async () => {
  const projectRoot = resolve(__dirname, "../..");
  const packageJson = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8"));
  assert.equal(packageJson.dependencies[VALIDATOR_IDENTITY.name], VALIDATOR_IDENTITY.version);
});
