import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { FilesystemSource } from "../indexer/filesystem.ts";
import { git, headCommit } from "../indexer/git.ts";
import { sourceMode } from "../indexer/source.ts";
import { isRepositoryPath } from "../paths.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Revision } from "../indexer/source.ts";

export function trackRevision(config: FacetConfig): () => Revision {
  const { repositoryPath: root, exclusions } = config;
  let head: (() => string) | undefined;
  let folder: FilesystemSource | undefined;
  return () => {
    if (sourceMode(root) === "git") {
      folder = undefined;
      head ??= trackHead(root);
      return { sourceMode: "git", commit: head() };
    }
    head = undefined;
    folder ??= new FilesystemSource(root, exclusions);
    return { sourceMode: "filesystem", commit: null, snapshot: folder.revision() };
  };
}

function readRef(path: string): string | undefined {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.size > 4096) {
    return undefined;
  }
  return readFileSync(path, "utf8").trim();
}

const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function trackHead(root: string): () => string {
  const [directory, common, format] = git(root, [
    "rev-parse",
    "--path-format=absolute",
    "--git-dir",
    "--git-common-dir",
    "--show-ref-format",
  ])
    .toString()
    .trimEnd()
    .split("\n");
  // Other reference backends, including reftable, stay under Git's control.
  if (!directory || !common || format !== "files") {
    return () => headCommit(root);
  }
  const path = join(directory, "HEAD");
  let packedKey = "";
  let packedCommit = "";
  return () => {
    const head = readRef(path);
    if (head && oid.test(head)) {
      return head;
    }
    if (!head?.startsWith("ref: refs/heads/")) {
      return headCommit(root);
    }
    const name = head.slice(5);
    if (!isRepositoryPath(name)) {
      return headCommit(root);
    }
    // A commit updates the loose branch reference while HEAD itself can stay unchanged.
    const ref = readRef(join(common, name));
    if (ref !== undefined) {
      return oid.test(ref) ? ref : headCommit(root);
    }
    const packed = lstatSync(join(common, "packed-refs"), { bigint: true, throwIfNoEntry: false });
    if (!packed?.isFile()) {
      return headCommit(root);
    }
    const key = [name, packed.ino, packed.size, packed.mtimeNs, packed.ctimeNs].join(":");
    if (key !== packedKey) {
      packedCommit = headCommit(root);
      packedKey = key;
    }
    return packedCommit;
  };
}
