import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { statSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { loadConfig } from "../cli/config.ts";
import { status } from "../engine/status.ts";
import { fixture } from "../fixture.ts";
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
