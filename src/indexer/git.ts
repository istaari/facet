import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";

import { FacetError } from "../errors.ts";

import { decodeFile, includePath, MAX_FILE, skipCounts } from "./files.ts";

import type { Skipped, Snapshot } from "./files.ts";

const objectId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

interface BlobInfo {
  path: string;
  oid: string;
  size: number;
}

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
  if (!includePath(path, exclusions, skipped)) {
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
    const text = decodeFile(path, content, skipped);
    if (text !== undefined) {
      files.set(path, text);
    }
  }
}

export function readSnapshot(
  root: string,
  commit: string,
  exclusions: readonly string[],
): Snapshot {
  if (!objectId.test(commit)) {
    throw new FacetError("Invalid commit ID.");
  }
  const skipped = skipCounts();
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
