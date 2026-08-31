#!/usr/bin/env node

import { resolve } from "node:path";

import { createBaseline, diffFindings, readBaseline, writeCanonicalFile } from "./baseline";
import { canonicalJson } from "./canonical";
import { requireDistinctFiles } from "./filesystem";
import { countFindings, violatesPolicy } from "./findings";
import {
  CliError,
  SCHEMA_VERSION,
  VALIDATOR_IDENTITY,
  type CheckReport,
  type FailOn,
  type OperationalErrorReport,
} from "./model";
import { portableFileLabel } from "./portability";
import { displayPath, validateTileset } from "./validator";

export interface CliIo {
  cwd: string;
  stderr: (text: string) => void;
  stdout: (text: string) => void;
}

interface ParsedCheck {
  baseline?: string;
  command: "check";
  failOn: FailOn;
  output?: string;
  target: string;
}

interface ParsedSnapshot {
  command: "snapshot";
  output: string;
  target: string;
}

type ParsedCommand = ParsedCheck | ParsedSnapshot | { command: "help" } | { command: "version" };

const HELP = `tileset-ci - deterministic 3D Tiles validation for CI

Usage:
  tileset-ci check <tileset> [--baseline <file>] [--fail-on <level>] [--output <file>]
  tileset-ci snapshot <tileset> --output <baseline>
  tileset-ci --help
  tileset-ci --version

Levels: error (default), warning, info, none
`;

function takeOptionValue(args: string[], index: number, option: string): string {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new CliError("USAGE", `${option} requires a value`);
  }
  return value;
}

function parseArgs(args: string[]): ParsedCommand {
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") return { command: "help" };
  if (args[0] === "--version" || args[0] === "-v") return { command: "version" };

  const command = args[0];
  if (command !== "check" && command !== "snapshot") {
    throw new CliError("USAGE", "Unknown command");
  }
  const target = args[1];
  if (!target || target.startsWith("--")) {
    throw new CliError("USAGE", `${command} requires a tileset path`);
  }

  let baseline: string | undefined;
  let output: string | undefined;
  let failOn: FailOn = "error";
  let sawBaseline = false;
  let sawFailOn = false;
  for (let index = 2; index < args.length; index += 1) {
    const option = args[index];
    if (option === "--baseline") {
      sawBaseline = true;
      baseline = takeOptionValue(args, index, option);
      index += 1;
    } else if (option === "--output") {
      output = takeOptionValue(args, index, option);
      index += 1;
    } else if (option === "--fail-on") {
      sawFailOn = true;
      const value = takeOptionValue(args, index, option);
      if (value !== "error" && value !== "warning" && value !== "info" && value !== "none") {
        throw new CliError("USAGE", "Unsupported --fail-on level");
      }
      failOn = value;
      index += 1;
    } else {
      throw new CliError("USAGE", "Unknown option");
    }
  }

  if (command === "snapshot") {
    if (!output) throw new CliError("USAGE", "snapshot requires --output <baseline>");
    if (sawBaseline || sawFailOn) {
      throw new CliError("USAGE", "snapshot accepts only --output");
    }
    return { command, output, target };
  }
  return { baseline, command, failOn, output, target };
}

async function runSnapshot(command: ParsedSnapshot, io: CliIo): Promise<number> {
  await requireDistinctFiles(
    resolve(io.cwd, command.target),
    resolve(io.cwd, command.output),
    "OUTPUT_OVERLAPS_INPUT",
    "The output path must not overwrite the input tileset",
  );
  const target = displayPath(command.target, io.cwd);
  const findings = await validateTileset(command.target, io.cwd);
  const baseline = createBaseline(target, findings);
  await writeCanonicalFile(resolve(io.cwd, command.output), baseline);
  io.stdout(canonicalJson(baseline));
  return 0;
}

async function runCheck(command: ParsedCheck, io: CliIo): Promise<number> {
  if (command.output) {
    await requireDistinctFiles(
      resolve(io.cwd, command.target),
      resolve(io.cwd, command.output),
      "OUTPUT_OVERLAPS_INPUT",
      "The output path must not overwrite the input tileset",
    );
  }
  if (command.baseline) {
    await requireDistinctFiles(
      resolve(io.cwd, command.target),
      resolve(io.cwd, command.baseline),
      "BASELINE_OVERLAPS_INPUT",
      "The baseline path must not be the input tileset",
    );
  }
  if (command.output && command.baseline) {
    await requireDistinctFiles(
      resolve(io.cwd, command.output),
      resolve(io.cwd, command.baseline),
      "OUTPUT_OVERLAPS_BASELINE",
      "The report output must not overwrite the baseline",
    );
  }

  const target = displayPath(command.target, io.cwd);
  const findings = await validateTileset(command.target, io.cwd);
  const baseline = command.baseline
    ? await readBaseline(resolve(io.cwd, command.baseline))
    : undefined;
  if (baseline && baseline.target !== target) {
    throw new CliError(
      "BASELINE_TARGET_MISMATCH",
      "The baseline target does not match the input target",
    );
  }

  const diff = baseline ? diffFindings(findings, baseline.findings) : null;
  const policyFindings = diff ? diff.new : findings;
  const failed = policyFindings.some((finding) => violatesPolicy(finding, command.failOn));
  const counts = countFindings(findings);
  const report: CheckReport = {
    baseline: command.baseline ? { path: portableFileLabel(command.baseline) } : null,
    diff,
    findings,
    outcome: failed ? "fail" : "pass",
    policy: {
      failOn: command.failOn,
      scope: baseline ? "new" : "all",
    },
    schemaVersion: SCHEMA_VERSION,
    summary: {
      ...counts,
      new: diff?.new.length ?? findings.length,
      resolved: diff?.resolved.length ?? 0,
      unchanged: diff?.unchanged.length ?? 0,
    },
    target,
    validator: VALIDATOR_IDENTITY,
  };

  const json = canonicalJson(report);
  if (command.output) await writeCanonicalFile(resolve(io.cwd, command.output), report);
  io.stdout(json);
  return failed ? 1 : 0;
}

export async function runCli(args: string[], io: CliIo): Promise<number> {
  try {
    const command = parseArgs(args);
    if (command.command === "help") {
      io.stdout(HELP);
      return 0;
    }
    if (command.command === "version") {
      io.stdout("0.1.0\n");
      return 0;
    }
    if (command.command === "snapshot") return await runSnapshot(command, io);
    return await runCheck(command, io);
  } catch (error) {
    const normalized =
      error instanceof CliError
        ? error
        : new CliError("OPERATION_FAILED", "The operation could not be completed");
    const report: OperationalErrorReport = {
      error: { code: normalized.code, message: normalized.message },
      outcome: "operational-error",
      schemaVersion: SCHEMA_VERSION,
    };
    io.stdout(canonicalJson(report));
    return 2;
  }
}

if (require.main === module) {
  void runCli(process.argv.slice(2), {
    cwd: process.cwd(),
    stderr: (text) => process.stderr.write(text),
    stdout: (text) => process.stdout.write(text),
  }).then((exitCode) => {
    process.exitCode = exitCode;
  });
}
