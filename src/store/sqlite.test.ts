import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { renameSync, statSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { loadConfig } from "../cli/config.ts";
import { status } from "../engine/status.ts";
import { fixture, folderFixture } from "../fixture.ts";
import { extract } from "../indexer/extract.ts";
import { refresh } from "../indexer/index.ts";

import { openIndexStore, openReader, publish, readGeneration, withWriter } from "./sqlite.ts";

test("the store opens an in-memory database and creates an FTS5 table", () => {
  const store = openIndexStore(":memory:");
  try {
    assert.equal(store.databasePath, ":memory:");
    assert.equal(typeof store.close, "function");
    assert.deepEqual(
      store.db.prepare("SELECT * FROM passage_fts WHERE passage_fts MATCH 'item'").all(),
      [],
    );
  } finally {
    store.close();
  }
});

test("publication is atomic, including FTS, while a second writer is excluded", async (t) => {
  const { root, data, commit, write } = fixture(t);
  write("a.ts", "export const original=1;");
  commit();
  const config = loadConfig({ FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data });
  const first = await refresh(config);
  const path = config.databasePath;
  const reader = openReader(path);
  assert.ok(reader);
  t.after(() => reader.close());
  await withWriter(path, async (db) => {
    await assert.rejects(
      withWriter(path, () => true),
      /already running/,
    );
    const next = { ...first.generation, id: randomUUID() };
    const replacement = extract(new Map([["b.ts", "export const replacement=2;"]]));
    const verify = (): void => {
      assert.equal(readGeneration(reader.db)?.id, first.generation.id);
      assert.equal(readGeneration(db)?.id, next.id);
      throw new Error("simulated interruption");
    };
    assert.throws(() => publish(db, replacement, next, verify), /interruption/);
    assert.equal(readGeneration(db)?.id, first.generation.id);
    assert.deepEqual(
      db.prepare("SELECT path FROM passage_fts WHERE passage_fts MATCH 'original'").all(),
      [{ path: "a.ts" }],
    );
    publish(db, replacement, next, () => {});
    assert.equal(readGeneration(reader.db)?.id, next.id);
    assert.deepEqual(
      reader.db.prepare("SELECT path FROM passage_fts WHERE passage_fts MATCH 'original'").all(),
      [],
    );
  });
  assert.equal(statSync(dirname(path)).mode & 0o777, 0o700);
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("refresh respects checkout boundaries, commits, exclusions and forced rebuilds", async (t) => {
  const { root, data, commit, write } = fixture(t);
  write("a.ts", "export const original=1;");
  const sha = commit();
  const env = { FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data };
  assert.throws(() => loadConfig({ ...env, FACET_DATA_DIRECTORY: join(root, "data") }), /outside/);
  symlinkSync(root, data, "dir");
  assert.throws(() => loadConfig(env), /outside/);
  const clean = { ...env, FACET_DATA_DIRECTORY: data + "-other" };
  const config = loadConfig(clean);
  assert.equal(status(config).state, "missing");
  const first = await refresh(config);
  assert.equal(first.generation.commit, sha);
  write("a.ts", "export const modified=2;");
  assert.equal(status(config).state, "current");
  assert.equal((await refresh(config)).changed, false);
  assert.notEqual((await refresh(config, true)).generation.id, first.generation.id);
  commit();
  assert.equal(status(config).state, "stale");
  const updated = await refresh(config);
  assert.equal(status(config).indexedCommit, updated.generation.commit);
  const excluded = loadConfig({ ...clean, FACET_EXCLUDE: "a.ts" });
  assert.equal(status(excluded).state, "incompatible");
  assert.equal((await refresh(excluded)).generation.coverage.files, 0);
  assert.throws(() => loadConfig({ ...clean, FACET_EXCLUDE: "../escape" }));
});

test("plain folders support refresh, rebuild and content-based freshness without Git", async (t) => {
  const { root, data, write } = folderFixture(t);
  const env = { FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data, FACET_EXCLUDE: "private" };
  const config = loadConfig(env);
  assert.throws(() => loadConfig({ ...env, FACET_DATA_DIRECTORY: join(root, "index") }), /outside/);
  assert.equal(status(config).sourceMode, "filesystem");
  assert.equal(status(config).state, "missing");
  const empty = await refresh(config);
  assert.equal(empty.generation.coverage.files, 0);
  write("src/a.ts", "export const one = 1;");
  write("private/key.md", "private");
  assert.equal(status(config).state, "stale");
  const first = await refresh(config);
  assert.equal(first.generation.sourceMode, "filesystem");
  assert.equal(first.generation.commit, null);
  assert.equal(first.generation.coverage.files, 1);
  const current = status(config);
  assert.equal(current.state, "current");
  assert.equal(current.currentCommit, null);
  assert.equal(current.indexedCommit, null);
  assert.equal(current.indexedSnapshot, first.generation.snapshot);
  assert.equal(current.currentSnapshot, current.indexedSnapshot);
  assert.match(first.generation.snapshot, /^[a-f0-9]{64}$/);
  write("private/key.md", "changed");
  assert.equal((await refresh(config)).changed, false);
  const forced = await refresh(config, true);
  assert.notEqual(forced.generation.id, first.generation.id);
  assert.equal(status(config).indexedSnapshot, first.generation.snapshot);
  write("src/a.ts", "export const two = 2;");
  assert.equal(status(config).state, "stale");
  const second = await refresh(config);
  assert.equal(second.generation.sourceMode, "filesystem");
  assert.notEqual(second.generation.snapshot, first.generation.snapshot);
  const different = loadConfig({ ...env, FACET_EXCLUDE: "private,src" });
  assert.equal(status(different).state, "incompatible");
  assert.equal((await refresh(different)).generation.coverage.files, 0);
});

test("legacy Git generations remain current and do not cross source modes", async (t) => {
  const { root, data, write, commit } = fixture(t);
  write("src/app.ts", "export const original = 1;");
  const sha = commit();
  const config = loadConfig({ FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data });
  const first = await refresh(config);
  await withWriter(config.databasePath, (db) => {
    db.exec("UPDATE generation SET record=json_remove(record, '$.sourceMode')");
  });
  assert.equal(status(config).state, "current");
  assert.equal(status(config).sourceMode, "git");
  assert.equal((await refresh(config)).generation.id, first.generation.id);
  renameSync(join(root, ".git"), join(data, "metadata"));
  assert.equal(status(config).state, "incompatible");
  const local = await refresh(config);
  assert.equal(local.generation.sourceMode, "filesystem");
  renameSync(join(data, "metadata"), join(root, ".git"));
  write("src/app.ts", "export const dirty = 2;");
  assert.equal(status(config).state, "incompatible");
  assert.equal((await refresh(config)).generation.commit, sha);
  assert.equal(status(config).state, "current");
});

test("a Git working tree without a commit never indexes the working files", async (t) => {
  const { root, data, write } = fixture(t);
  write("draft.md", "not yet committed");
  const config = loadConfig({ FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data });
  await assert.rejects(refresh(config), /Git snapshot/);
});
