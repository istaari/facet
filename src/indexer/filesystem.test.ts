import assert from "node:assert/strict";
import { mkdirSync, renameSync, statSync, symlinkSync, unlinkSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { fixture, folderFixture } from "../fixture.ts";

import { FilesystemSource } from "./filesystem.ts";
import { projectRoot, sourceMode } from "./source.ts";

test("detect plain folders, Git checkouts and linked worktrees without a dirty-file fallback", (t) => {
  const { root, write } = folderFixture(t);
  assert.equal(projectRoot(root), root);
  assert.equal(sourceMode(root), "filesystem");
  write("src/example.ts", "export const a = 1;");
  assert.throws(() => projectRoot(join(root, "missing")), /directory/);
  assert.throws(() => projectRoot(join(root, "src/example.ts")), /directory/);
  write(".git", "gitdir: missing");
  assert.throws(() => projectRoot(root), /Git/);
  assert.throws(() => projectRoot(join(root, "src")), /root/);
  const git = fixture(t);
  assert.equal(sourceMode(projectRoot(git.root)), "git");
  git.write("src/a.ts", "export const b = 2;");
  git.commit();
  assert.throws(() => projectRoot(join(git.root, "src")), /root/);
  git.run("worktree", "add", "-q", "--detach", git.data);
  assert.equal(sourceMode(projectRoot(git.data)), "git");
});

test("filesystem snapshots include eligible text and metadata and prune excluded trees and links", (t) => {
  const { root, data, write } = folderFixture(t);
  write("docs/notes.md", "# Notes\nDO NOT EDIT");
  write("src/hello world.tsx", "export const x = 1;");
  write("tsconfig.json", "{}");
  write("package.json", "{}");
  write("other/package.json", "{}");
  write("vendor/third.ts", "outside");
  write("node_modules/a/a.js", "outside");
  write("build/file.ts", "outside");
  write("private/hide.ts", "outside");
  write("private-notes.js", "keep");
  write("bad.md", Buffer.from([255]));
  write("src/binary.js", Buffer.from([0]));
  write("bundle.min.js", "skip");
  write("generated.js", "// @generated");
  write("large.ts", Buffer.alloc(1024 * 1024 + 1));
  write("another/.git/HEAD", "ref: refs/heads/main");
  write("another/dirty.ts", "outside");
  mkdirSync(data);
  symlinkSync(join(root, "private/hide.ts"), join(root, "alias.ts"));
  symlinkSync(data, join(root, "linked"), "dir");
  symlinkSync(root, join(root, "cycle"), "dir");
  const source = new FilesystemSource(root, ["private"]);
  const { files, skipped, snapshot } = source.read();
  assert.deepEqual(
    [...files.keys()],
    ["docs/notes.md", "package.json", "private-notes.js", "src/hello world.tsx", "tsconfig.json"],
  );
  const expected = {
    nonRegular: 4,
    excluded: 1,
    generated: 5,
    unsupported: 1,
    oversized: 1,
    binary: 2,
    invalidPath: 0,
  };
  assert.deepEqual(skipped, expected);
  write("private/hide.ts", "changed");
  write("node_modules/new.ts", "skip");
  assert.equal(source.revision(), snapshot);
  assert.equal(new FilesystemSource(root, ["private"]).revision(), snapshot);
});

test("filesystem revisions track the paths and contents of saved files, including metadata", (t) => {
  const { root, write } = folderFixture(t);
  const source = new FilesystemSource(root, []);
  const empty = source.revision();
  write("a.ts", "export const a = 0;");
  const original = source.revision();
  assert.notEqual(original, empty);
  const a = join(root, "a.ts");
  const b = join(root, "b.ts");
  const time = statSync(a).mtime;
  write("a.ts", "export const a = 1;");
  utimesSync(a, time, time);
  assert.notEqual(source.revision(), original);
  write("a.ts", "export const a = 0;");
  assert.equal(source.revision(), original);
  renameSync(a, b);
  assert.notEqual(source.revision(), original);
  unlinkSync(b);
  assert.equal(source.revision(), empty);
  write("tsconfig.json", "{}");
  assert.notEqual(source.revision(), empty);
});
