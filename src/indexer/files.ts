import { isUtf8 } from "node:buffer";

import { inPath, isRepositoryPath, sourcePath } from "../paths.ts";

export const MAX_FILE = 1024 * 1024;
const ignored = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  "vendor",
  "third_party",
  "generated",
  "__generated__",
  ".next",
  ".yarn",
]);

export type Skipped = Record<
  "nonRegular" | "excluded" | "generated" | "unsupported" | "oversized" | "binary" | "invalidPath",
  number
>;

export interface Snapshot {
  files: Map<string, string>;
  skipped: Skipped;
}

export function skipCounts(): Skipped {
  return {
    nonRegular: 0,
    excluded: 0,
    generated: 0,
    unsupported: 0,
    oversized: 0,
    binary: 0,
    invalidPath: 0,
  };
}

export function includePath(
  path: string,
  exclusions: readonly string[],
  skipped: Skipped,
  directory = false,
): boolean {
  if (!isRepositoryPath(path)) {
    skipped.invalidPath++;
    return false;
  }
  if (exclusions.some((value) => inPath(path, value))) {
    skipped.excluded++;
    return false;
  }
  if (
    path.split("/").some((part) => ignored.has(part)) ||
    (!directory && /\.(?:min|generated|gen)\.[^.]+$/i.test(path))
  ) {
    skipped.generated++;
    return false;
  }
  if (!directory && !sourcePath(path) && path !== "package.json" && path !== "tsconfig.json") {
    skipped.unsupported++;
    return false;
  }
  return true;
}

export function decodeFile(path: string, content: Buffer, skipped: Skipped): string | undefined {
  if (content.includes(0) || !isUtf8(content)) {
    skipped.binary++;
    return undefined;
  }
  const text = content.toString();
  if (/@generated\b|DO NOT EDIT\b/i.test(text.slice(0, 256)) && !/\.m(?:arkdown|d)$/i.test(path)) {
    skipped.generated++;
    return undefined;
  }
  return text;
}
