import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import process from "node:process";

import { loadConfig } from "../src/cli/config.ts";
import { RetrievalEngine } from "../src/engine/index.ts";
import { headCommit } from "../src/indexer/git.ts";
import { publish, withWriter } from "../src/store/sqlite.ts";

const count = 10_000;
const dimensions = 384;
const samples = 80;
const folder = mkdtempSync(join(tmpdir(), "facet-bench-"));
const env = { FACET_REPOSITORY_PATH: process.cwd(), FACET_DATA_DIRECTORY: folder };
const local = loadConfig(env);
const hybridEnv = {
  ...env,
  FACET_EMBEDDING_URL: "https://fixture.invalid/embed",
  FACET_EMBEDDING_MODEL: "synthetic",
  FACET_EMBEDDING_DIMENSIONS: String(dimensions),
  FACET_EMBEDDING_API_KEY: "fixture",
};
const hybrid = loadConfig(hybridEnv);
const commit = headCommit(local.repositoryPath);
const vector = Array.from({ length: dimensions }, (_, i) => Number(i === 0));

const send = () =>
  Promise.resolve(globalThis.Response.json({ data: [{ index: 0, embedding: vector }] }));

function build(config) {
  const files = [];
  const vectors = new Map();
  for (let i = 0; i < count; i++) {
    const name = "item" + i;
    const text = `export const ${name} = "shared example ${i}";`;
    const part = { name, text, startLine: 1, endLine: 1 };
    const symbol = { name, kind: "variable", exported: true, startLine: 1, endLine: 1 };
    const file = {
      path: `area${i % 10}/${name}.ts`,
      entry: false,
      markdown: false,
      passages: [part],
      symbols: [symbol],
      dependencies: [],
    };
    files.push(file);
    if (config.models) {
      const values = new Float32Array(dimensions);
      values[i === 0 ? 0 : 1 + (i % (dimensions - 1))] = 1;
      vectors.set(part, {
        digest: createHash("sha256").update(text).digest("hex"),
        data: Buffer.from(values.buffer),
      });
    }
  }
  const coverage = { files: count, passages: count, symbols: count, dependencies: 0, skipped: {} };
  const embedding = config.models
    ? { model: "synthetic", identity: config.models.identity, dimensions, count }
    : undefined;
  const generation = {
    id: randomUUID(),
    publishedAt: new Date().toISOString(),
    commit,
    fingerprint: config.fingerprint,
    coverage,
    embedding,
  };
  return withWriter(config.databasePath, (db) => publish(db, files, generation, () => {}, vectors));
}

function stats(values) {
  values.sort((a, b) => a - b);
  const percentile = (p) => Number(values[Math.ceil(values.length * p) - 1].toFixed(3));
  return { median: percentile(0.5), p95: percentile(0.95) };
}

async function measure(run, expected) {
  const elapsed = [];
  const provider = [];
  let first;
  for (let i = 0; i < samples + 6; i++) {
    const start = performance.now();
    const result = await run();
    const duration = performance.now() - start;
    assert.equal(result.commit, commit);
    assert.equal(result.mode, expected);
    assert.equal(result.results[0]?.name, "item0");
    if (!i) {
      first = Number(duration.toFixed(3));
    }
    if (i >= 6) {
      elapsed.push(duration - (result.providerMs ?? 0));
      provider.push(result.providerMs ?? 0);
    }
  }
  return { firstMs: first, localMs: stats(elapsed), mockProviderMs: stats(provider) };
}

try {
  await build(local);
  const engine = new RetrievalEngine(local);
  const lookup = await measure(() => engine.symbols("item0"), "local");
  const lexical = await measure(() => engine.search("item0"), "full-text");
  engine.close();
  await build(hybrid);
  const search = new RetrievalEngine(hybrid, send);
  const exact = await measure(() => search.search("item0"), "hybrid");
  const broad = await measure(() => search.search("shared item0"), "hybrid");
  search.close();
  const report = {
    node: process.version,
    count,
    dimensions,
    samples,
    lookup,
    lexical,
    exact,
    broad,
    peakRssMiB: Math.ceil(process.resourceUsage().maxRSS / 1024),
  };
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
