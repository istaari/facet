import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";

import { FacetError } from "../errors.ts";

import { decodeFile, includePath, MAX_FILE, skipCounts } from "./files.ts";
import { hasGitMetadata } from "./source.ts";

import type { Skipped, Snapshot } from "./files.ts";
import type { Hash } from "node:crypto";
import type { BigIntStats } from "node:fs";

interface CachedFile {
  info: BigIntStats;
  digest?: Buffer | undefined;
}

function unchanged(current: BigIntStats | undefined, previous: BigIntStats): boolean {
  return (
    current?.ctimeNs === previous.ctimeNs &&
    current.mtimeNs === previous.mtimeNs &&
    current.size === previous.size &&
    current.ino === previous.ino &&
    current.dev === previous.dev
  );
}

function changed(): FacetError {
  return new FacetError("Project files changed. Run facet refresh again.", "SOURCE_CHANGED");
}

function readRegularFile(path: string, expected: BigIntStats): Buffer {
  // Bound the read even if a file grows or is replaced between enumeration and open.
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(fd, { bigint: true });
    if (!info.isFile() || !unchanged(info, expected) || realpathSync(path) !== path) {
      throw changed();
    }
    const size = Number(expected.size);
    const bytes = Buffer.alloc(size);
    let offset = 0;
    while (offset < size) {
      const count = readSync(fd, bytes, offset, size - offset, null);
      if (!count) {
        throw changed();
      }
      offset += count;
    }
    if (!unchanged(fstatSync(fd, { bigint: true }), expected)) {
      throw changed();
    }
    return bytes;
  } finally {
    closeSync(fd);
  }
}

interface Scan {
  hash: Hash;
  skipped: Skipped;
  files: Map<string, string> | undefined;
  cache: Map<string, CachedFile>;
}

export class FilesystemSource {
  private cache = new Map<string, CachedFile>();
  private snapshot: string | undefined;

  constructor(
    private readonly root: string,
    private readonly exclusions: readonly string[],
  ) {}

  read(): Snapshot & { snapshot: string } {
    const files = new Map<string, string>();
    return { files, ...this.scan(files) };
  }

  revision(): string {
    if (this.snapshot !== undefined && this.unchangedTree()) {
      return this.snapshot;
    }
    return this.scan().snapshot;
  }

  private unchangedTree(): boolean {
    // Directory timestamps cover added, removed and renamed entries. Check files for in-place edits.
    for (const [path, { info }] of this.cache) {
      if (!unchanged(lstatSync(path, { bigint: true, throwIfNoEntry: false }), info)) {
        return false;
      }
    }
    return true;
  }

  private scan(files?: Map<string, string>): { snapshot: string; skipped: Skipped } {
    const scan: Scan = {
      hash: createHash("sha256"),
      skipped: skipCounts(),
      files,
      cache: new Map(),
    };
    this.walk("", scan);
    this.cache = scan.cache;
    this.snapshot = scan.hash.digest("hex");
    return { snapshot: this.snapshot, skipped: scan.skipped };
  }

  private walk(directory: string, scan: Scan): void {
    const absolute = join(this.root, directory);
    const info = lstatSync(absolute, { bigint: true });
    if (!info.isDirectory() || realpathSync(absolute) !== absolute) {
      throw changed();
    }
    scan.cache.set(absolute, { info });
    if (hasGitMetadata(absolute)) {
      if (!directory) {
        throw changed();
      }
      scan.skipped.nonRegular++;
      return;
    }
    const entries = readdirSync(absolute, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.name === b.name) {
        return 0;
      }
      return a.name < b.name ? -1 : 1;
    });
    for (const entry of entries) {
      const path = directory ? directory + "/" + entry.name : entry.name;
      if (!entry.isDirectory() && !entry.isFile()) {
        scan.skipped.nonRegular++;
      } else if (includePath(path, this.exclusions, scan.skipped, entry.isDirectory())) {
        if (entry.isDirectory()) {
          this.walk(path, scan);
        } else {
          this.addFile(path, scan);
        }
      }
    }
  }

  private addFile(path: string, scan: Scan): void {
    const absolute = join(this.root, path);
    const info = lstatSync(absolute, { bigint: true });
    if (!info.isFile()) {
      throw changed();
    }
    if (info.size > MAX_FILE) {
      scan.cache.set(absolute, { info });
      scan.skipped.oversized++;
      return;
    }
    // The server caches file digests, never source text.
    let cached = this.cache.get(absolute);
    if (scan.files || !cached || !unchanged(info, cached.info)) {
      const bytes = readRegularFile(absolute, info);
      const text = decodeFile(path, bytes, scan.skipped);
      const digest = text === undefined ? undefined : createHash("sha256").update(bytes).digest();
      cached = { info, digest };
      if (text !== undefined) {
        scan.files?.set(path, text);
      }
    }
    scan.cache.set(absolute, cached);
    if (cached.digest) {
      // Paths cannot contain NUL. Each digest has a fixed width.
      scan.hash.update(path).update("\0").update(cached.digest);
    }
  }
}
