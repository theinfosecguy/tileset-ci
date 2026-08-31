import { realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";

import { CliError } from "./model";

async function resolvedRealPath(filePath: string): Promise<string | undefined> {
  try {
    return await realpath(filePath);
  } catch {
    return undefined;
  }
}

async function fileIdentity(
  filePath: string,
): Promise<{ device: bigint; inode: bigint } | undefined> {
  try {
    const value = await stat(filePath, { bigint: true });
    return { device: value.dev, inode: value.ino };
  } catch {
    return undefined;
  }
}

export async function pathsReferToSameFile(
  firstPath: string,
  secondPath: string,
): Promise<boolean> {
  const first = resolve(firstPath);
  const second = resolve(secondPath);
  if (first === second) return true;

  const [firstReal, secondReal] = await Promise.all([
    resolvedRealPath(first),
    resolvedRealPath(second),
  ]);
  if (firstReal !== undefined && secondReal !== undefined && firstReal === secondReal) return true;

  const [firstIdentity, secondIdentity] = await Promise.all([
    fileIdentity(first),
    fileIdentity(second),
  ]);
  return (
    firstIdentity !== undefined &&
    secondIdentity !== undefined &&
    firstIdentity.device === secondIdentity.device &&
    firstIdentity.inode === secondIdentity.inode &&
    (firstIdentity.device !== 0n || firstIdentity.inode !== 0n)
  );
}

export async function requireDistinctFiles(
  firstPath: string,
  secondPath: string,
  code: string,
  message: string,
): Promise<void> {
  if (await pathsReferToSameFile(firstPath, secondPath)) {
    throw new CliError(code, message);
  }
}
