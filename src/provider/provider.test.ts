import assert from "node:assert/strict";
import { test } from "node:test";

import { z } from "zod";

import { loadConfig } from "../cli/config.ts";
import { RetrievalEngine } from "../engine/index.ts";
import { fuse } from "../engine/rank.ts";
import { status } from "../engine/status.ts";
import { fixture, folderFixture } from "../fixture.ts";
import { refresh } from "../indexer/index.ts";

import { modelConfig } from "./config.ts";
import { ModelProvider } from "./index.ts";

const credentials = {
  FACET_EMBEDDING_URL: "https://embed.example.invalid/v1/embeddings",
  FACET_EMBEDDING_MODEL: "fixture",
  FACET_EMBEDDING_DIMENSIONS: "2",
  FACET_EMBEDDING_API_KEY: "example-one",
  FACET_RERANK_URL: "https://rank.example.invalid/rerank",
  FACET_RERANK_MODEL: "rank",
  FACET_RERANK_API_KEY: "example-two",
};

const requests = z.object({
  input: z.array(z.string()).optional(),
  documents: z.array(z.string()).optional(),
});

function fake(calls: string[]): typeof fetch {
  return (url, options) => {
    assert.equal(options?.redirect, "error");
    const body = options.body;
    assert.ok(typeof body === "string");
    calls.push(body);
    const { input, documents } = requests.parse(JSON.parse(body));
    const headers = new Headers(options.headers);
    if (input) {
      assert.equal(url, credentials.FACET_EMBEDDING_URL);
      assert.equal(headers.get("authorization"), "Bearer example-one");
      const data = input
        .map((text, index) => ({ index, embedding: text.includes("session") ? [3, 0] : [0, 2] }))
        .reverse();
      return Promise.resolve(Response.json({ data }));
    }
    assert.ok(documents);
    assert.equal(url, credentials.FACET_RERANK_URL);
    assert.equal(headers.get("authorization"), "Bearer example-two");
    const results = documents
      .map((text, index) => ({ index, relevance_score: text.includes("cookie") ? 1 : 0 }))
      .reverse();
    return Promise.resolve(Response.json({ results }));
  };
}

test("hosted input is opt-in, deduplicated and reused by content across commits", async (t) => {
  const { root, data, write, commit } = fixture(t);
  const env = {
    ...credentials,
    FACET_REPOSITORY_PATH: root,
    FACET_DATA_DIRECTORY: data,
    FACET_EXCLUDE: "private",
  };
  const config = loadConfig(env);
  const calls: string[] = [];
  const send = fake(calls);
  write("includes.md", "session");
  write("duplicate.md", "session");
  write("private/ignore.md", "excluded");
  write("omit.ts", 'const password = "sample-only-value";');
  write("package.json", '{"description":"metadata"}');
  commit();
  write("duplicate.md", "dirty");
  const result = await refresh(config, false, send);
  assert.equal(result.generation.embedding?.count, 2);
  assert.deepEqual(
    calls.map((body) => JSON.parse(body) as unknown),
    [{ input: ["session"], model: "fixture" }],
  );
  write("duplicate.md", "session");
  write("other.md", "cookie");
  commit();
  await refresh(config, false, send);
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[1] ?? ""), { model: "fixture", input: ["cookie"] });
  const engine = new RetrievalEngine(config, send);
  t.after(() => engine.close());
  const match = await engine.search("session");
  assert.equal(match.mode, "hybrid-reranked");
  assert.equal(match.results[0]?.path, "other.md");
  assert.deepEqual(
    (await engine.search("session", "other.md")).results.map((hit) => hit.path),
    ["other.md"],
  );
  const blocked = await engine.search('password = "sample-only-value"');
  assert.equal(blocked.mode, "full-text");
  assert.deepEqual(blocked.warnings, ["QUERY_WITHHELD"]);
  assert.doesNotMatch(
    calls.join(""),
    /private|excluded|sample-only|metadata|dirty|includes\.md|example-one/,
  );
  const changed = loadConfig({ ...env, FACET_EMBEDDING_MODEL: "new-model" });
  assert.equal(status(changed).state, "incompatible");
  await refresh(changed, false, send);
  assert.match(calls.at(-1) ?? "", /new-model/);
});

test("fusion, invalid responses, outages and stale indexes have distinct outcomes", async (t) => {
  assert.deepEqual(
    fuse(
      [
        [1, 2],
        [3, 2],
      ],
      2,
    ),
    [2, 1],
  );
  const { root, data, write, commit } = fixture(t);
  const env = { ...credentials, FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data };
  const config = loadConfig(env);
  write("alpha.md", "session");
  write("beta.md", "cookie");
  const original = commit();
  const calls: string[] = [];
  const send = fake(calls);
  await refresh(config, false, send);
  const unavailable: typeof fetch = (url) =>
    Promise.resolve(new Response(typeof url === "string" ? url : "", { status: 403 }));
  const offline = new RetrievalEngine(config, unavailable);
  t.after(() => offline.close());
  const text = await offline.search("cookie");
  assert.equal(text.mode, "full-text");
  assert.equal(text.results[0]?.path, "beta.md");
  assert.deepEqual(text.warnings, ["EMBEDDING_PROVIDER_REJECTED"]);
  assert.deepEqual((await offline.search("nothing")).results, []);
  const hybrid = new RetrievalEngine(config, (url, opts) =>
    url === credentials.FACET_RERANK_URL ? unavailable(url) : send(url, opts),
  );
  const result = await hybrid.search("session");
  t.after(() => hybrid.close());
  assert.equal(result.mode, "hybrid");
  assert.equal(result.results[0]?.path, "alpha.md");
  assert.deepEqual(result.warnings, ["RERANK_PROVIDER_REJECTED"]);
  const wrong: typeof fetch = () =>
    Promise.resolve(Response.json({ data: [{ index: 0, embedding: [1] }] }));
  write("beta.md", "changed");
  commit();
  await assert.rejects(refresh(config, false, wrong), /DIMENSIONS/);
  assert.equal(status(config).indexedCommit, original);
  const stale = new RetrievalEngine(config, send);
  t.after(() => stale.close());
  const previous = calls.length;
  await assert.rejects(stale.search("session"), /refresh/);
  assert.equal(calls.length, previous);
  await assert.rejects(
    refresh(config, false, (url, opts) => {
      write("delta.md", "new");
      commit();
      return send(url, opts);
    }),
    /HEAD changed/,
  );
  assert.equal(status(config).indexedCommit, original);
});

test("a concurrent refresh during reranking cannot mix citations", async (t) => {
  const { root, data, write, commit } = fixture(t);
  const env = { ...credentials, FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data };
  const config = loadConfig(env);
  write("a.md", "cookie");
  const old = commit();
  const send = fake([]);
  await refresh(config, false, send);
  const engine = new RetrievalEngine(config, async (url, opts) => {
    if (url === credentials.FACET_RERANK_URL) {
      write("a.md", "session");
      commit();
      await refresh(config, false, send);
    }
    return send(url, opts);
  });
  const result = await engine.search("cookie");
  t.after(() => engine.close());
  assert.equal(result.commit, old);
  assert.equal(result.results[0]?.text, "cookie");
  assert.notEqual(status(config).indexedCommit, old);
});

test("model validation, response limits, timeouts and retry count", async () => {
  assert.equal(modelConfig({}), undefined);
  assert.throws(() =>
    modelConfig({
      ...credentials,
      FACET_EMBEDDING_URL: credentials.FACET_EMBEDDING_URL.replace("https", "http"),
    }),
  );
  assert.throws(() =>
    modelConfig({ ...credentials, FACET_RERANK_URL: "https://example.invalid?token=fake" }),
  );
  const config = modelConfig(credentials);
  assert.ok(config);
  let attempts = 0;
  const retry = new ModelProvider(config, () => {
    attempts++;
    return Promise.resolve(new Response("", { status: 503 }));
  });
  await assert.rejects(retry.embed(["example"]), /UNAVAILABLE/);
  assert.equal(attempts, 2);
  await assert.rejects(retry.embed(["example"], AbortSignal.abort()), /TIMEOUT/);
  const invalid = new ModelProvider(config, () =>
    Promise.resolve(Response.json({ data: [{ index: 1, embedding: [0, 1] }] })),
  );
  await assert.rejects(invalid.embed(["example"]), /INDEX/);
  const large = new ModelProvider(config, () =>
    Promise.resolve(new Response("a".repeat(8 * 1024 * 1024 + 1))),
  );
  await assert.rejects(large.embed(["example"]), /SIZE/);
  const duplicate = { index: 0, relevance_score: 1 };
  const badRanks = new ModelProvider(config, () =>
    Promise.resolve(Response.json({ results: [duplicate, duplicate] })),
  );
  await assert.rejects(badRanks.rerank("q", ["a", "b"], AbortSignal.timeout(2000)), /INDEX/);
});

test("cached exact top k agrees with exhaustive scoring and reloads after publication", async (t) => {
  const { root, data, write, commit } = fixture(t);
  const env = { ...credentials, FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data };
  const config = loadConfig(env);
  const send: typeof fetch = (_url, options) => {
    const body = options?.body;
    assert.ok(typeof body === "string");
    const { input } = requests.parse(JSON.parse(body));
    assert.ok(input);
    const entries = input.map((text, index) => {
      const number = Number(text);
      const embedding = text === "probe" ? [1, 0] : [Math.cos(number), Math.sin(number)];
      return { index, embedding };
    });
    return Promise.resolve(Response.json({ data: entries }));
  };
  const ids = Array.from({ length: 97 }, (_, i) => i);
  for (const id of ids) {
    write("samples/" + String(id).padStart(3, "0") + ".md", String(id));
  }
  commit();
  await refresh(config, false, send);
  const engine = new RetrievalEngine(config, send);
  t.after(() => engine.close());
  const first = await engine.search("probe", "samples", 10);
  ids.sort((a, b) => Math.cos(b) - Math.cos(a));
  const expected = ids.slice(0, 10).map(String);
  assert.deepEqual(
    first.results.map((hit) => hit.text),
    expected,
  );
  assert.deepEqual((await engine.search("probe", "unindexed")).results, []);
  write("samples/000.md", "3");
  commit();
  await refresh(config, false, send);
  const next = await engine.search("probe", "samples", 10);
  assert.notEqual(first.generation, next.generation);
  assert.equal(next.results[0]?.text, expected[1]);
});

test("filesystem refresh rolls back on concurrent edits and blocks stale hosted searches", async (t) => {
  const { root, data, write } = folderFixture(t);
  const env = {
    ...credentials,
    FACET_REPOSITORY_PATH: root,
    FACET_DATA_DIRECTORY: data,
    FACET_EXCLUDE: "private",
  };
  const config = loadConfig(env);
  write("note.md", "first");
  write("private/notes.md", "excluded");
  const calls: string[] = [];
  const send = fake(calls);
  const previous = await refresh(config, false, send);
  assert.doesNotMatch(calls.join(""), /excluded/);
  write("note.md", "second");
  await assert.rejects(
    refresh(config, false, (url, options) => {
      write("note.md", "third");
      return send(url, options);
    }),
    /Project files changed/,
  );
  assert.equal(status(config).generation, previous.generation.id);
  assert.equal(status(config).state, "stale");
  const engine = new RetrievalEngine(config, send);
  t.after(() => engine.close());
  const count = calls.length;
  await assert.rejects(engine.search("third"), /refresh/);
  assert.equal(calls.length, count);
  await refresh(config, false, send);
  const result = await engine.search("third");
  assert.equal(result.sourceMode, "filesystem");
  assert.equal(result.snapshot, status(config).currentSnapshot);
  assert.equal(result.mode, "hybrid-reranked");
  assert.equal(result.results[0]?.text, "third");
});
