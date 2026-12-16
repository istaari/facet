import { lstatSync, realpathSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import { z } from "zod";

import { FacetError } from "../errors.ts";

import { checkoutRoot } from "./git.ts";

// Existing Git generations have a commit and no sourceMode field.
export const revisionSchema = z.union([
  z.object({
    sourceMode: z.literal("git").default("git"),
    commit: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  }),
  z.object({
    sourceMode: z.literal("filesystem"),
    commit: z.null(),
    snapshot: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);
export type Revision = z.infer<typeof revisionSchema>;

export function sameRevision(left: Revision, right: Revision): boolean {
  return left.sourceMode === "git"
    ? left.commit === right.commit
    : right.sourceMode === "filesystem" && left.snapshot === right.snapshot;
}

function hasEntry(directory: string, name: string): boolean {
  return lstatSync(join(directory, name), { throwIfNoEntry: false }) !== undefined;
}

export function hasGitMetadata(directory: string): boolean {
  return (
    hasEntry(directory, ".git") ||
    (hasEntry(directory, "HEAD") && hasEntry(directory, "objects") && hasEntry(directory, "refs"))
  );
}

export function sourceMode(root: string): Revision["sourceMode"] {
  // A linked worktree has a .git file. Errors in a checkout must never expose dirty files.
  if (hasGitMetadata(root)) {
    return "git";
  }
  let parent = dirname(root);
  while (parent !== root) {
    if (hasGitMetadata(parent)) {
      throw new FacetError("Select the root of a Git working tree.");
    }
    root = parent;
    parent = dirname(root);
  }
  return "filesystem";
}

export function projectRoot(path: string): string {
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) {
    throw new FacetError("Select an existing local project directory.", "CONFIG_ERROR");
  }
  const root = realpathSync(path);
  return sourceMode(root) === "git" ? checkoutRoot(root) : root;
}
