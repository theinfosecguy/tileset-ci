import { realpath, stat } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";

import { Validators } from "3d-tiles-validator";

import { issueToFinding, sortFindings } from "./findings";
import { CliError, type Finding } from "./model";
import { createFindingTextSanitizer, portableFileLabel } from "./portability";

function isOutsideDirectory(directory: string, target: string): boolean {
  const candidate = relative(directory, target);
  return candidate === ".." || candidate.startsWith(`..${sep}`) || isAbsolute(candidate);
}

export function displayPath(inputPath: string, cwd: string): string {
  const logical = relative(resolve(cwd), resolve(cwd, inputPath));
  if (isOutsideDirectory(resolve(cwd), resolve(cwd, inputPath))) {
    throw new CliError(
      "INPUT_OUTSIDE_WORKDIR",
      "The input tileset must be inside the working directory",
    );
  }
  return logical.split(sep).join("/") || portableFileLabel(inputPath);
}

export async function validateTileset(inputPath: string, cwd: string): Promise<Finding[]> {
  const logicalPath = displayPath(inputPath, cwd);
  const absolute = resolve(cwd, inputPath);
  let inputStat;
  try {
    inputStat = await stat(absolute);
  } catch {
    throw new CliError("INPUT_NOT_FOUND", `Input file does not exist: ${logicalPath}`);
  }
  if (!inputStat.isFile()) {
    throw new CliError("INPUT_NOT_FILE", `Input path is not a file: ${logicalPath}`);
  }

  try {
    const [realInput, realWorkingDirectory] = await Promise.all([realpath(absolute), realpath(cwd)]);
    if (isOutsideDirectory(realWorkingDirectory, realInput)) {
      throw new CliError(
        "INPUT_OUTSIDE_WORKDIR",
        "The input tileset must be inside the working directory",
      );
    }
    if (
      extname(absolute).toLowerCase() !== ".json" ||
      extname(realInput).toLowerCase() !== ".json"
    ) {
      throw new CliError("INPUT_FORMAT_UNSUPPORTED", "This MVP accepts only .json tileset files");
    }
    const sanitizer = createFindingTextSanitizer({
      inputPaths: [absolute, realInput],
      workingDirectories: [resolve(cwd), realWorkingDirectory],
    });
    const result = await Validators.validateTilesetFile(realInput);
    return sortFindings(result.issues.map((issue) => issueToFinding(issue, sanitizer)));
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError("VALIDATION_OPERATION_FAILED", "The upstream validator could not process the input");
  }
}
