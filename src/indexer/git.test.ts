import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { fixture } from "../fixture.ts";

import { checkoutRoot, headCommit, readSnapshot } from "./git.ts";

test("snapshot batches only eligible committed Git blobs", (t) => {
  const { root, write, commit } = fixture(t);
  write("folder/a b.ts", "export const count = 3;");
  write("private/key.md", "excluded");
  write("private-notes.md", "public");
  write("bad.js", Buffer.from([255, 0]));
  write("binary.ts", Buffer.from([255]));
  write("bundle.min.js", "minified");
  write("dist/output.js", "compiled");
  write("generated.ts", "// @generated\nexport const a = 42;");
  write("big.ts", Buffer.alloc(1024 * 1024 + 1));
  write("nested/package.json", "{}");
  symlinkSync("private/key.md", join(root, "alias.md"));
  const sha = commit();
  write("folder/a b.ts", "dirty");
  write("loose.ts", "untracked");
  assert.equal(checkoutRoot(root), root);
  assert.throws(() => checkoutRoot(join(root, "folder")));
  assert.equal(headCommit(root), sha);
  const { files, skipped } = readSnapshot(root, sha, ["private"]);
  assert.deepEqual(
    [...files],
    [
      ["folder/a b.ts", "export const count = 3;"],
      ["private-notes.md", "public"],
    ],
  );
  const expected = {
    nonRegular: 1,
    excluded: 1,
    generated: 3,
    unsupported: 1,
    oversized: 1,
    binary: 2,
    invalidPath: 0,
  };
  assert.deepEqual(skipped, expected);
});
