const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { spawnSync } = require("node:child_process");

const projectRoot = resolve(__dirname, "..");
const cli = join(projectRoot, "dist/src/cli.js");
const invalid = join(projectRoot, "fixtures/invalid/tileset.json");

function run(args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: projectRoot,
    encoding: "utf8",
  });
}

const first = run(["check", "fixtures/invalid/tileset.json"]);
const second = run(["check", "fixtures/invalid/tileset.json"]);
assert.equal(first.status, 1);
assert.equal(second.status, 1);
assert.equal(first.stderr, "");
assert.equal(second.stderr, "");
assert.equal(first.stdout, second.stdout);

const scratch = mkdtempSync(join(tmpdir(), "tileset-ci-repro-"));
try {
  const baseline = join(scratch, "baseline.json");
  const snapshotOne = run(["snapshot", invalid, "--output", baseline]);
  assert.equal(snapshotOne.status, 0);
  const firstBytes = readFileSync(baseline, "utf8");
  const snapshotTwo = run(["snapshot", invalid, "--output", baseline]);
  assert.equal(snapshotTwo.status, 0);
  assert.equal(firstBytes, readFileSync(baseline, "utf8"));
  assert.equal(snapshotOne.stdout, snapshotTwo.stdout);
} finally {
  rmSync(scratch, { force: true, recursive: true });
}

process.stdout.write("reproducibility check passed\n");
