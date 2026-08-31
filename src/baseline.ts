import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import { canonicalJson, sha256 } from "./canonical";
import { sortFindings } from "./findings";
import {
  CliError,
  SCHEMA_VERSION,
  VALIDATOR_IDENTITY,
  type Baseline,
  type BaselineDiff,
  type Finding,
  type FindingCore,
  type Severity,
} from "./model";
import { isPortableFindingMessage, isPortableFindingPath } from "./portability";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSeverity(value: unknown): Severity {
  if (value === "ERROR" || value === "WARNING" || value === "INFO") return value;
  throw new CliError("BASELINE_INVALID", "A baseline finding has an invalid severity");
}

function parseCore(value: unknown): FindingCore {
  if (!isRecord(value)) {
    throw new CliError("BASELINE_INVALID", "A baseline finding must be an object");
  }
  if (
    typeof value.type !== "string" ||
    typeof value.path !== "string" ||
    typeof value.message !== "string" ||
    !Array.isArray(value.causes)
  ) {
    throw new CliError("BASELINE_INVALID", "A baseline finding is missing required fields");
  }
  if (!isPortableFindingPath(value.path) || !isPortableFindingMessage(value.message)) {
    throw new CliError("BASELINE_INVALID", "A baseline finding contains a non-portable path");
  }
  return {
    causes: value.causes.map(parseCore),
    message: value.message,
    path: value.path,
    severity: parseSeverity(value.severity),
    type: value.type,
  };
}

function parseFinding(value: unknown): Finding {
  if (!isRecord(value) || typeof value.fingerprint !== "string") {
    throw new CliError("BASELINE_INVALID", "A baseline finding has no fingerprint");
  }
  const core = parseCore(value);
  const expected = sha256(core);
  if (value.fingerprint !== expected) {
    throw new CliError("BASELINE_INVALID", "A baseline finding fingerprint is invalid");
  }
  return { ...core, fingerprint: expected };
}

export function createBaseline(target: string, findings: readonly Finding[]): Baseline {
  return {
    findings: sortFindings(findings),
    schemaVersion: SCHEMA_VERSION,
    target,
    validator: VALIDATOR_IDENTITY,
  };
}

export async function writeCanonicalFile(filePath: string, value: unknown): Promise<void> {
  const directory = dirname(filePath);
  await mkdir(directory, { recursive: true });
  const temporaryPath = join(directory, `.${basename(filePath)}.${randomUUID()}.tmp`);
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(temporaryPath, "wx", 0o666);
    await handle.writeFile(canonicalJson(value), "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporaryPath, filePath);
  } finally {
    if (handle) await handle.close().catch(() => undefined);
    await unlink(temporaryPath).catch(() => undefined);
  }
}

export async function readBaseline(filePath: string): Promise<Baseline> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    throw new CliError("BASELINE_INVALID", "The baseline file is missing or is not valid JSON");
  }

  if (!isRecord(parsed) || parsed.schemaVersion !== SCHEMA_VERSION) {
    throw new CliError("BASELINE_INVALID", `The baseline must use schemaVersion ${SCHEMA_VERSION}`);
  }
  if (typeof parsed.target !== "string" || !Array.isArray(parsed.findings)) {
    throw new CliError("BASELINE_INVALID", "The baseline is missing required fields");
  }
  if (
    !isRecord(parsed.validator) ||
    parsed.validator.name !== VALIDATOR_IDENTITY.name ||
    parsed.validator.version !== VALIDATOR_IDENTITY.version
  ) {
    throw new CliError(
      "BASELINE_VALIDATOR_MISMATCH",
      `The baseline must be regenerated with ${VALIDATOR_IDENTITY.name} ${VALIDATOR_IDENTITY.version}`,
    );
  }

  return createBaseline(parsed.target, parsed.findings.map(parseFinding));
}

export function diffFindings(
  current: readonly Finding[],
  baseline: readonly Finding[],
): BaselineDiff {
  const remaining = new Map<string, Finding[]>();
  for (const finding of baseline) {
    const matches = remaining.get(finding.fingerprint) ?? [];
    matches.push(finding);
    remaining.set(finding.fingerprint, matches);
  }

  const result: BaselineDiff = { new: [], resolved: [], unchanged: [] };
  for (const finding of current) {
    const matches = remaining.get(finding.fingerprint);
    const match = matches?.shift();
    if (match) {
      result.unchanged.push(finding);
      if (matches?.length === 0) remaining.delete(finding.fingerprint);
    } else {
      result.new.push(finding);
    }
  }
  for (const matches of remaining.values()) result.resolved.push(...matches);

  return {
    new: sortFindings(result.new),
    resolved: sortFindings(result.resolved),
    unchanged: sortFindings(result.unchanged),
  };
}
