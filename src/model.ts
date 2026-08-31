export const SCHEMA_VERSION = 1 as const;

// The dependency is exactly pinned in package.json. A test keeps this value in sync.
export const VALIDATOR_IDENTITY = {
  name: "3d-tiles-validator",
  version: "0.6.1",
} as const;

export type Severity = "ERROR" | "WARNING" | "INFO";
export type FailOn = "error" | "warning" | "info" | "none";

export interface FindingCore {
  causes: FindingCore[];
  message: string;
  path: string;
  severity: Severity;
  type: string;
}

export interface Finding extends FindingCore {
  fingerprint: string;
}

export interface FindingCounts {
  errors: number;
  infos: number;
  total: number;
  warnings: number;
}

export interface Baseline {
  findings: Finding[];
  schemaVersion: typeof SCHEMA_VERSION;
  target: string;
  validator: typeof VALIDATOR_IDENTITY;
}

export interface BaselineDiff {
  new: Finding[];
  resolved: Finding[];
  unchanged: Finding[];
}

export interface CheckReport {
  baseline: null | {
    path: string;
  };
  diff: BaselineDiff | null;
  findings: Finding[];
  outcome: "pass" | "fail";
  policy: {
    failOn: FailOn;
    scope: "all" | "new";
  };
  schemaVersion: typeof SCHEMA_VERSION;
  summary: FindingCounts & {
    new: number;
    resolved: number;
    unchanged: number;
  };
  target: string;
  validator: typeof VALIDATOR_IDENTITY;
}

export interface OperationalErrorReport {
  error: {
    code: string;
    message: string;
  };
  outcome: "operational-error";
  schemaVersion: typeof SCHEMA_VERSION;
}

export class CliError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CliError";
  }
}
