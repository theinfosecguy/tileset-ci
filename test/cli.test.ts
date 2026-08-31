import assert from "node:assert/strict";
import { copyFile, link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import { runCli } from "../src/cli";

const projectRoot = resolve(__dirname, "../..");

async function invoke(args: string[], cwd = projectRoot) {
  let stdout = "";
  let stderr = "";
  const code = await runCli(args, {
    cwd,
    stderr: (text) => {
      stderr += text;
    },
    stdout: (text) => {
      stdout += text;
    },
  });
  return { code, json: JSON.parse(stdout), stderr, stdout };
}

test("valid fixture passes with no findings", async () => {
  const result = await invoke(["check", "fixtures/valid/tileset.json"]);
  assert.equal(result.code, 0);
  assert.equal(result.json.outcome, "pass");
  assert.deepEqual(result.json.summary, {
    errors: 0,
    infos: 0,
    new: 0,
    resolved: 0,
    total: 0,
    unchanged: 0,
    warnings: 0,
  });
  assert.equal(result.stderr, "");
  assert.doesNotMatch(result.stdout, /"date"/);
});

test("invalid fixture fails and produces byte-identical reports", async () => {
  const args = ["check", "fixtures/invalid/tileset.json"];
  const first = await invoke(args);
  const second = await invoke(args);
  assert.equal(first.code, 1);
  assert.equal(first.json.outcome, "fail");
  assert.equal(first.json.summary.errors, 4);
  assert.equal(first.json.summary.total, 4);
  assert.equal(first.stdout, second.stdout);
  assert.equal(first.stderr, "");
});

test("reports are byte-identical for the same input in different directories", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-portable-"));
  const firstDirectory = join(scratch, "first-machine");
  const secondDirectory = join(scratch, "second-machine");
  const firstTarget = join(firstDirectory, "tileset.json");
  const secondTarget = join(secondDirectory, "tileset.json");
  try {
    await mkdir(firstDirectory, { recursive: true });
    await mkdir(secondDirectory, { recursive: true });
    await copyFile(join(projectRoot, "fixtures/invalid/tileset.json"), firstTarget);
    await copyFile(join(projectRoot, "fixtures/invalid/tileset.json"), secondTarget);

    const first = await invoke(["check", "tileset.json"], firstDirectory);
    const second = await invoke(["check", "tileset.json"], secondDirectory);
    assert.equal(first.code, 1);
    assert.equal(second.code, 1);
    assert.equal(first.stdout, second.stdout);
    assert.equal(first.json.target, "tileset.json");
    assert.doesNotMatch(first.stdout, new RegExp(scratch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});

test("upstream missing-content paths are portable across directories", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-content-path-"));
  const firstDirectory = join(scratch, "machine-a");
  const secondDirectory = join(scratch, "machine-b");
  const firstTarget = join(firstDirectory, "tileset.json");
  const secondTarget = join(secondDirectory, "tileset.json");
  const tileset = JSON.stringify({
    asset: { version: "1.1" },
    geometricError: 0,
    root: {
      boundingVolume: { box: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] },
      content: { uri: "missing.glb" },
      geometricError: 0,
      refine: "ADD",
    },
  });
  try {
    await mkdir(firstDirectory, { recursive: true });
    await mkdir(secondDirectory, { recursive: true });
    await writeFile(firstTarget, tileset, "utf8");
    await writeFile(secondTarget, tileset, "utf8");

    const first = await invoke(["check", "tileset.json"], firstDirectory);
    const second = await invoke(["check", "tileset.json"], secondDirectory);
    assert.equal(first.code, 1);
    assert.equal(second.code, 1);
    assert.equal(first.stdout, second.stdout);
    assert.match(first.stdout, /<ABSOLUTE_PATH>/);
    assert.doesNotMatch(first.stdout, new RegExp(scratch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});

test("archive inputs are rejected portably before upstream validation", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-archive-"));
  const firstArchive = join(scratch, "one", "broken.3tz");
  const secondArchive = join(scratch, "two", "broken.3tz");
  try {
    await mkdir(join(scratch, "one"), { recursive: true });
    await mkdir(join(scratch, "two"), { recursive: true });
    await writeFile(firstArchive, "not an archive", "utf8");
    await writeFile(secondArchive, "different malformed bytes", "utf8");

    const first = await invoke(["check", "broken.3tz"], join(scratch, "one"));
    const second = await invoke(["check", "broken.3tz"], join(scratch, "two"));
    assert.equal(first.code, 2);
    assert.equal(second.code, 2);
    assert.equal(first.json.error.code, "INPUT_FORMAT_UNSUPPORTED");
    assert.equal(first.stdout, second.stdout);
    assert.doesNotMatch(first.stdout, /\/private\/|\/Users\/|\/home\/|[A-Za-z]:\\/);
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});

test("policy can report without failing and output bytes match stdout", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-report-"));
  const reportPath = join(scratch, "report.json");
  try {
    const result = await invoke([
      "check",
      "fixtures/invalid/tileset.json",
      "--fail-on",
      "none",
      "--output",
      reportPath,
    ]);
    assert.equal(result.code, 0);
    assert.equal(result.json.outcome, "pass");
    assert.equal(result.json.summary.errors, 4);
    assert.equal(await readFile(reportPath, "utf8"), result.stdout);
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});

test("snapshot and diff fail only on new policy findings", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-test-"));
  const target = join(scratch, "tileset.json");
  const baselinePath = join(scratch, "baseline.json");
  try {
    await copyFile(join(projectRoot, "fixtures/invalid/tileset.json"), target);

    const snapshot = await invoke(["snapshot", "tileset.json", "--output", "baseline.json"], scratch);
    assert.equal(snapshot.code, 0);
    assert.equal(snapshot.json.findings.length, 4);
    assert.equal(await readFile(baselinePath, "utf8"), snapshot.stdout);

    const unchanged = await invoke(["check", "tileset.json", "--baseline", "baseline.json"], scratch);
    assert.equal(unchanged.code, 0);
    assert.equal(unchanged.json.outcome, "pass");
    assert.equal(unchanged.json.diff.unchanged.length, 4);
    assert.equal(unchanged.json.diff.new.length, 0);

    const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
    baseline.findings.pop();
    await writeFile(baselinePath, JSON.stringify(baseline), "utf8");
    const introduced = await invoke(["check", "tileset.json", "--baseline", "baseline.json"], scratch);
    assert.equal(introduced.code, 1);
    assert.equal(introduced.json.diff.new.length, 1);

    await invoke(["snapshot", "tileset.json", "--output", "baseline.json"], scratch);
    await copyFile(join(projectRoot, "fixtures/valid/tileset.json"), target);
    const resolvedFindings = await invoke(
      ["check", "tileset.json", "--baseline", "baseline.json"],
      scratch,
    );
    assert.equal(resolvedFindings.code, 0);
    assert.equal(resolvedFindings.json.diff.resolved.length, 4);
    assert.equal(resolvedFindings.json.findings.length, 0);
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});

test("a baseline cannot be reused for a different logical input path", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-target-binding-"));
  try {
    await mkdir(join(scratch, "one"), { recursive: true });
    await mkdir(join(scratch, "two"), { recursive: true });
    await copyFile(
      join(projectRoot, "fixtures/invalid/tileset.json"),
      join(scratch, "one/tileset.json"),
    );
    await copyFile(
      join(projectRoot, "fixtures/valid/tileset.json"),
      join(scratch, "two/tileset.json"),
    );

    const snapshot = await invoke(
      ["snapshot", "one/tileset.json", "--output", "baseline.json"],
      scratch,
    );
    assert.equal(snapshot.code, 0);
    assert.equal(snapshot.json.target, "one/tileset.json");

    const mismatched = await invoke(
      ["check", "two/tileset.json", "--baseline", "baseline.json"],
      scratch,
    );
    assert.equal(mismatched.code, 2);
    assert.equal(mismatched.json.error.code, "BASELINE_TARGET_MISMATCH");
    assert.doesNotMatch(mismatched.stdout, new RegExp(scratch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});

test(
  "a .json symlink cannot bypass resolved archive rejection",
  { skip: process.platform === "win32" },
  async () => {
    const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-resolved-extension-"));
    try {
      await writeFile(join(scratch, "broken.3tz"), "not an archive", "utf8");
      await symlink(join(scratch, "broken.3tz"), join(scratch, "alias.json"));
      const result = await invoke(["check", "alias.json"], scratch);
      assert.equal(result.code, 2);
      assert.equal(result.json.error.code, "INPUT_FORMAT_UNSUPPORTED");
      assert.doesNotMatch(result.stdout, new RegExp(scratch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    } finally {
      await rm(scratch, { force: true, recursive: true });
    }
  },
);

test(
  "a workdir-local symlink cannot resolve to an external tileset",
  { skip: process.platform === "win32" },
  async () => {
    const workspace = await mkdtemp(join(tmpdir(), "tileset-ci-contained-"));
    const external = await mkdtemp(join(tmpdir(), "tileset-ci-external-"));
    try {
      const externalTarget = join(external, "tileset.json");
      await copyFile(join(projectRoot, "fixtures/invalid/tileset.json"), externalTarget);
      await symlink(externalTarget, join(workspace, "alias.json"));
      const result = await invoke(["check", "alias.json"], workspace);
      assert.equal(result.code, 2);
      assert.equal(result.json.error.code, "INPUT_OUTSIDE_WORKDIR");
      assert.doesNotMatch(result.stdout, new RegExp(external.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    } finally {
      await rm(workspace, { force: true, recursive: true });
      await rm(external, { force: true, recursive: true });
    }
  },
);

test("missing input is an operational error", async () => {
  const result = await invoke(["check", "fixtures/missing/tileset.json"]);
  assert.equal(result.code, 2);
  assert.equal(result.json.outcome, "operational-error");
  assert.equal(result.json.error.code, "INPUT_NOT_FOUND");
});

test("output cannot overwrite the input", async () => {
  const result = await invoke([
    "snapshot",
    "fixtures/valid/tileset.json",
    "--output",
    "fixtures/valid/tileset.json",
  ]);
  assert.equal(result.code, 2);
  assert.equal(result.json.error.code, "OUTPUT_OVERLAPS_INPUT");
});

test(
  "symlinks and hardlinks cannot alias input, baseline, or output",
  { skip: process.platform === "win32" },
  async () => {
    for (const kind of ["symlink", "hardlink"] as const) {
      const scratch = await mkdtemp(join(tmpdir(), `tileset-ci-${kind}-`));
      const target = join(scratch, "tileset.json");
      const original = await readFile(join(projectRoot, "fixtures/invalid/tileset.json"), "utf8");
      const createReference = async (source: string, destination: string) => {
        if (kind === "symlink") await symlink(source, destination);
        else await link(source, destination);
      };
      try {
        await writeFile(target, original, "utf8");

        const aliasedOutput = join(scratch, "aliased-output.json");
        await createReference(target, aliasedOutput);
        const outputResult = await invoke(
          ["snapshot", "tileset.json", "--output", "aliased-output.json"],
          scratch,
        );
        assert.equal(outputResult.code, 2);
        assert.equal(outputResult.json.error.code, "OUTPUT_OVERLAPS_INPUT");
        assert.equal(await readFile(target, "utf8"), original);

        const aliasedBaseline = join(scratch, "aliased-baseline.json");
        await createReference(target, aliasedBaseline);
        const baselineResult = await invoke(
          ["check", "tileset.json", "--baseline", "aliased-baseline.json"],
          scratch,
        );
        assert.equal(baselineResult.code, 2);
        assert.equal(baselineResult.json.error.code, "BASELINE_OVERLAPS_INPUT");

        const baseline = join(scratch, "baseline.json");
        const snapshot = await invoke(
          ["snapshot", "tileset.json", "--output", "baseline.json"],
          scratch,
        );
        assert.equal(snapshot.code, 0);
        const baselineBytes = await readFile(baseline, "utf8");
        const aliasedReport = join(scratch, "aliased-report.json");
        await createReference(baseline, aliasedReport);
        const reportResult = await invoke(
          [
            "check",
            "tileset.json",
            "--baseline",
            "baseline.json",
            "--output",
            "aliased-report.json",
          ],
          scratch,
        );
        assert.equal(reportResult.code, 2);
        assert.equal(reportResult.json.error.code, "OUTPUT_OVERLAPS_BASELINE");
        assert.equal(await readFile(baseline, "utf8"), baselineBytes);
      } finally {
        await rm(scratch, { force: true, recursive: true });
      }
    }
  },
);

test("snapshot rejects an explicitly supplied --fail-on flag", async () => {
  const scratch = await mkdtemp(join(tmpdir(), "tileset-ci-args-"));
  const output = join(scratch, "baseline.json");
  try {
    const result = await invoke([
      "snapshot",
      "fixtures/valid/tileset.json",
      "--output",
      output,
      "--fail-on",
      "error",
    ]);
    assert.equal(result.code, 2);
    assert.equal(result.json.error.code, "USAGE");
    await assert.rejects(readFile(output, "utf8"));
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
});
