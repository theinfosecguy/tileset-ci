import { basename, dirname, sep } from "node:path";

export interface PathSanitizerInput {
  inputPaths: string[];
  workingDirectories: string[];
}

export interface FindingTextSanitizer {
  message: (value: string) => string;
  path: (value: string) => string;
}

interface Replacement {
  token: string;
  value: string;
}

const WINDOWS_ABSOLUTE_PATH = /\b[A-Za-z]:\/[^\s"'<>:,;)}\]]+/g;
const FILE_URI_ABSOLUTE_PATH = /file:\/\/\/[^\s"'<>:,;)}\]]+/g;
const POSIX_ABSOLUTE_PATH =
  /(?<![A-Za-z0-9_])\/(?:Users|home|private|tmp|var|opt|Volumes|mnt|media|workspace|workspaces|builds|github|app|srv|data)(?:\/[^\s"'<>:,;)}\]]+)+/g;
const POSIX_ABSOLUTE_MESSAGE_PATH =
  /(?<![:/A-Za-z0-9_])\/(?:[^\s"'<>:,;)}\]]+\/)+[^\s"'<>:,;)}\]]+/g;

function slashPath(value: string): string {
  return value.split(sep).join("/").replaceAll("\\", "/");
}

function variants(value: string): string[] {
  const normalized = slashPath(value);
  return [normalized, encodeURI(normalized), encodeURIComponent(normalized)];
}

function createReplacements(input: PathSanitizerInput): Replacement[] {
  const replacements: Replacement[] = [];
  const add = (value: string, token: string) => {
    for (const variant of variants(value)) {
      if (variant.length > 1) replacements.push({ token, value: variant });
    }
  };

  for (const inputPath of input.inputPaths) add(inputPath, "<INPUT>");
  for (const inputPath of input.inputPaths) add(dirname(inputPath), "<INPUT_DIR>");
  for (const workingDirectory of input.workingDirectories) add(workingDirectory, "<WORKDIR>");

  const unique = new Map<string, Replacement>();
  for (const replacement of replacements) {
    if (!unique.has(replacement.value)) unique.set(replacement.value, replacement);
  }
  return [...unique.values()].sort(
    (a, b) => b.value.length - a.value.length || (a.value < b.value ? -1 : 1),
  );
}

function applyKnownReplacements(value: string, replacements: Replacement[]): string {
  let result = slashPath(value);
  for (const replacement of replacements) {
    result = result.replaceAll(replacement.value, replacement.token);
  }
  return result
    .replaceAll("file://<INPUT>", "<INPUT>")
    .replaceAll("file://<INPUT_DIR>", "<INPUT_DIR>")
    .replaceAll("file://<WORKDIR>", "<WORKDIR>");
}

function redactUnknownAbsolutePaths(value: string, includeRoot: boolean): string {
  let result = value
    .replace(FILE_URI_ABSOLUTE_PATH, "<ABSOLUTE_PATH>")
    .replace(WINDOWS_ABSOLUTE_PATH, "<ABSOLUTE_PATH>")
    .replace(POSIX_ABSOLUTE_PATH, "<ABSOLUTE_PATH>");
  if (includeRoot) result = result.replace(POSIX_ABSOLUTE_MESSAGE_PATH, "<ABSOLUTE_PATH>");
  return result;
}

export function createFindingTextSanitizer(input: PathSanitizerInput): FindingTextSanitizer {
  const replacements = createReplacements(input);
  return {
    message: (value) => redactUnknownAbsolutePaths(applyKnownReplacements(value, replacements), true),
    path: (value) => redactUnknownAbsolutePaths(applyKnownReplacements(value, replacements), false),
  };
}

export function defaultFindingTextSanitizer(): FindingTextSanitizer {
  return createFindingTextSanitizer({ inputPaths: [], workingDirectories: [] });
}

export function portableFileLabel(filePath: string): string {
  return basename(slashPath(filePath)) || "input.json";
}

export function isPortableFindingMessage(value: string): boolean {
  return redactUnknownAbsolutePaths(slashPath(value), true) === value;
}

export function isPortableFindingPath(value: string): boolean {
  return redactUnknownAbsolutePaths(slashPath(value), false) === value;
}
