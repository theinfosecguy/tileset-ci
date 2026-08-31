import type { ValidationIssue } from "3d-tiles-validator";

import { sha256 } from "./canonical";
import type { FailOn, Finding, FindingCore, FindingCounts, Severity } from "./model";
import { CliError } from "./model";
import {
  defaultFindingTextSanitizer,
  type FindingTextSanitizer,
} from "./portability";

const severityOrder: Record<Severity, number> = {
  ERROR: 0,
  WARNING: 1,
  INFO: 2,
};

function asSeverity(value: unknown): Severity {
  if (value === "ERROR" || value === "WARNING" || value === "INFO") {
    return value;
  }
  throw new CliError(
    "UPSTREAM_FORMAT_UNSUPPORTED",
    `The validator returned an unsupported severity: ${String(value)}`,
  );
}

function compareCore(a: FindingCore, b: FindingCore): number {
  return (
    severityOrder[a.severity] - severityOrder[b.severity] ||
    compareText(a.type, b.type) ||
    compareText(a.path, b.path) ||
    compareText(a.message, b.message) ||
    compareText(JSON.stringify(a.causes), JSON.stringify(b.causes))
  );
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function compareFindings(a: Finding, b: Finding): number {
  return compareCore(a, b) || compareText(a.fingerprint, b.fingerprint);
}

function issueToCore(issue: ValidationIssue, sanitizer: FindingTextSanitizer): FindingCore {
  const causes = issue.causes.map((cause) => issueToCore(cause, sanitizer)).sort(compareCore);
  return {
    causes,
    message: sanitizer.message(issue.message),
    path: sanitizer.path(issue.path),
    severity: asSeverity(issue.severity),
    type: issue.type,
  };
}

export function issueToFinding(
  issue: ValidationIssue,
  sanitizer = defaultFindingTextSanitizer(),
): Finding {
  const core = issueToCore(issue, sanitizer);
  return {
    ...core,
    fingerprint: sha256(core),
  };
}

export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort(compareFindings);
}

export function countFindings(findings: readonly Finding[]): FindingCounts {
  const counts: FindingCounts = { errors: 0, infos: 0, total: findings.length, warnings: 0 };
  for (const finding of findings) {
    if (finding.severity === "ERROR") counts.errors += 1;
    if (finding.severity === "WARNING") counts.warnings += 1;
    if (finding.severity === "INFO") counts.infos += 1;
  }
  return counts;
}

export function violatesPolicy(finding: Finding, failOn: FailOn): boolean {
  if (failOn === "none") return false;
  if (failOn === "error") return finding.severity === "ERROR";
  if (failOn === "warning") return finding.severity !== "INFO";
  return true;
}
