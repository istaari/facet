import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { gitExecutable } from "./indexer/git.ts";

import type { TestContext } from "node:test";

export function folderFixture(t: TestContext): {
  root: string;
  data: string;
  write: (path: string, text: string | Buffer) => void;
} {
  const base = mkdtempSync(join(tmpdir(), "facet-test-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "repo");
  const data = join(base, "index");
  mkdirSync(root);
  const write = (path: string, text: string | Buffer): void => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  return { root, data, write };
}

export function fixture(t: TestContext): ReturnType<typeof folderFixture> & {
  run: (...args: string[]) => string;
  commit: () => string;
} {
  const { root, data, write } = folderFixture(t);
  const run = (...args: string[]): string =>
    execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
  run("init", "-q", "-b", "main");
  run("config", "user.email", "fixture@example.invalid");
  run("config", "user.name", "Fixture");
  run("config", "commit.gpgsign", "false");
  const commit = (): string => {
    run("add", "-A");
    run("commit", "-q", "-m", "fixture");
    return run("rev-parse", "HEAD");
  };
  return { root, data, run, write, commit };
}
