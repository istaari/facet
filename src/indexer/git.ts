import { isUtf8 } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

import { FacetError } from "../errors.ts";
import { inPath, isRepositoryPath, sourcePath } from "../paths.ts";

const MAX_FILE = 1024 * 1024;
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
const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

interface BlobInfo {
  path: string;
  oid: string;
  size: number;
}

export type Skipped = Record<
  "nonRegular" | "excluded" | "generated" | "unsupported" | "oversized" | "binary" | "invalidPath",
  number
>;

export function gitExecutable(): string {
  const executable = process.platform === "win32" ? "git.exe" : "git";
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (isAbsolute(dir) && existsSync(join(dir, executable))) {
      return join(dir, executable);
    }
  }
  throw new FacetError("Install Git and add its directory to PATH.");
}

export function git(root: string, args: string[], input?: string): Buffer {
  // Inherited Git settings can select another checkout or trigger a fetch.
  const env: NodeJS.ProcessEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
  );
  env.GIT_NO_LAZY_FETCH = "1";
  env.GIT_NO_REPLACE_OBJECTS = "1";
  env.GIT_OPTIONAL_LOCKS = "0";
  env.GIT_ALLOW_PROTOCOL = "";
  const options = {
    cwd: root,
    env,
    input,
    stdio: "pipe" as const,
    maxBuffer: 64 * MAX_FILE,
    timeout: 30_000,
  };
  try {
    return execFileSync(gitExecutable(), args, options);
  } catch {
    throw new FacetError(
      "Cannot read the local Git snapshot. Check the checkout, commit and local objects.",
    );
  }
}

export function checkoutRoot(path: string): string {
  const root = realpathSync(path);
  if (
    git(root, ["rev-parse", "--show-prefix"]).toString().trim() !== "" ||
    git(root, ["rev-parse", "--is-inside-work-tree"]).toString().trim() !== "true"
  ) {
    throw new FacetError("Select the root of a Git working tree.");
  }
  return root;
}

export function headCommit(root: string): string {
  const oid = git(root, ["rev-parse", "--verify", "HEAD^{commit}"]).toString().trim();
  if (!objectId.test(oid)) {
    throw new FacetError("Invalid commit ID.");
  }
  return oid;
}

function selectBlob(
  record: string,
  exclusions: readonly string[],
  skipped: Skipped,
): BlobInfo | undefined {
  const split = record.indexOf("\t");
  const [mode, type, oid, length] = record.slice(0, split).split(/ +/);
  const path = record.slice(split + 1);
  const size = Number(length);
  if (type !== "blob" || (mode !== "100644" && mode !== "100755")) {
    skipped.nonRegular++;
    return;
  }
  if (!oid || !objectId.test(oid) || !Number.isSafeInteger(size) || size < 0) {
    throw new FacetError("Invalid Git tree entry.");
  }
  if (!isRepositoryPath(path)) {
    skipped.invalidPath++;
    return;
  }
  if (exclusions.some((value) => inPath(path, value))) {
    skipped.excluded++;
    return;
  }
  if (
    path.split("/").some((part) => ignored.has(part)) ||
    /\.(?:min|generated|gen)\.[^.]+$/i.test(path)
  ) {
    skipped.generated++;
    return;
  }
  if (!sourcePath(path) && path !== "package.json" && path !== "tsconfig.json") {
    skipped.unsupported++;
    return;
  }
  if (size > MAX_FILE) {
    skipped.oversized++;
    return;
  }
  return { oid, path, size };
}

function readBlobs(
  root: string,
  batch: BlobInfo[],
  files: Map<string, string>,
  skipped: Skipped,
): void {
  const body = git(root, ["cat-file", "--batch"], batch.map((item) => item.oid + "\n").join(""));
  let cursor = 0;
  for (const { oid, path, size } of batch) {
    const headerEnd = body.indexOf(10, cursor);
    const end = headerEnd + 1 + size;
    if (
      headerEnd < 0 ||
      body.toString("ascii", cursor, headerEnd) !== `${oid} blob ${size}` ||
      body[end] !== 10
    ) {
      throw new FacetError("Incomplete Git object batch.");
    }
    const content = body.subarray(headerEnd + 1, end);
    cursor = end + 1;
    if (content.includes(0) || !isUtf8(content)) {
      skipped.binary++;
      continue;
    }
    const text = content.toString();
    if (
      /@generated\b|DO NOT EDIT\b/i.test(text.slice(0, 256)) &&
      !/\.m(?:arkdown|d)$/i.test(path)
    ) {
      skipped.generated++;
      continue;
    }
    files.set(path, text);
  }
}

export function readSnapshot(
  root: string,
  commit: string,
  exclusions: readonly string[],
): { files: Map<string, string>; skipped: Skipped } {
  if (!objectId.test(commit)) {
    throw new FacetError("Invalid commit ID.");
  }
  const skipped: Skipped = {
    nonRegular: 0,
    excluded: 0,
    generated: 0,
    unsupported: 0,
    oversized: 0,
    binary: 0,
    invalidPath: 0,
  };
  const files = new Map<string, string>();
  let batch: BlobInfo[] = [];
  let bytes = 0;
  for (const record of git(root, ["ls-tree", "-rlz", commit]).toString().split("\0")) {
    if (!record) {
      continue;
    }
    const blob = selectBlob(record, exclusions, skipped);
    if (!blob) {
      continue;
    }
    if (batch.length >= 1024 || bytes + blob.size > 8 * MAX_FILE) {
      readBlobs(root, batch, files, skipped);
      batch = [];
      bytes = 0;
    }
    batch.push(blob);
    bytes += blob.size;
  }
  if (batch.length) {
    readBlobs(root, batch, files, skipped);
  }
  return { files, skipped };
}
