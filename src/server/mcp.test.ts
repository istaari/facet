import assert from "node:assert/strict";
import { renameSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { loadConfig } from "../cli/config.ts";
import { fixture, folderFixture } from "../fixture.ts";
import { refresh } from "../indexer/index.ts";

import { respond } from "./index.ts";
import { createFacetServer, INDEX_STATUS_TOOL } from "./mcp.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { TestContext } from "node:test";

const resultSchema = z.object({
  content: z.array(z.object({ type: z.literal("text"), text: z.string() })).min(1),
  structuredContent: z.record(z.string(), z.unknown()),
});

async function connect(
  t: TestContext,
  config: FacetConfig,
): Promise<{
  client: Client;
  call: (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;
}> {
  const server = createFacetServer(config);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "facet-test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  t.after(async () => {
    await client.close();
  });
  const call = async (
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    const { content, structuredContent } = resultSchema.parse(result);
    assert.equal(content[0]?.text, JSON.stringify(structuredContent));
    return structuredContent;
  };
  return { client, call };
}

test("SDK tools discover, cite and refresh a committed project without restarting", async (t) => {
  const { root, data, commit, write } = fixture(t);
  const config = loadConfig({ FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data });
  write("src/a.ts", 'import {verify} from "../lib/token";\nexport const check = verify;');
  write("lib/token.ts", "// public\nexport function verify() { return true; }");
  write("library/other.js", "function verify() {}");
  write("docs/plan.md", "# Cookies\nStore a session cookie.");
  write("package.json", '{"bin":"src/a.ts"}');
  const sha = commit();
  const { client, call } = await connect(t, config);
  const { tools } = await client.listTools();
  assert.deepEqual(
    new Set(tools.map((tool) => tool.name)),
    new Set([
      INDEX_STATUS_TOOL,
      "facet_search",
      "facet_find_symbol",
      "facet_dependencies",
      "facet_overview",
    ]),
  );
  assert.equal((await call(INDEX_STATUS_TOOL)).state, "missing");
  const search = { name: "facet_search", arguments: { query: "verify" } };
  assert.equal((await client.callTool(search)).isError, true);
  await refresh(config);
  assert.equal((await call(INDEX_STATUS_TOOL)).state, "current");
  const code = await call("facet_search", { query: "verify", path: "lib", limit: 1 });
  assert.equal(code.sourceMode, "git");
  assert.equal(code.commit, sha);
  assert.equal(code.mode, "full-text");
  const hit = {
    path: "lib/token.ts",
    startLine: 2,
    endLine: 2,
    name: "verify",
    text: "export function verify() { return true; }",
  };
  assert.deepEqual(code.results, [hit]);
  const docs = await call("facet_search", { query: '"cookie" OR NOT *' });
  assert.ok(JSON.stringify(docs.results).includes("Store a session cookie."));
  assert.deepEqual((await call("facet_search", { query: '"() *' })).results, []);
  const definitions = await call("facet_find_symbol", { name: "verify" });
  assert.equal(z.array(z.unknown()).parse(definitions.results).length, 2);
  const edge = {
    path: "src/a.ts",
    line: 1,
    kind: "import",
    specifier: "../lib/token",
    status: "resolved",
    target: "lib/token.ts",
  };
  assert.deepEqual((await call("facet_dependencies", { path: "src/a.ts" })).results, [edge]);
  const incoming = await call("facet_dependencies", {
    path: "lib/token.ts",
    direction: "incoming",
  });
  assert.deepEqual(incoming.results, [edge]);
  const view = await call("facet_overview");
  assert.deepEqual(view.entryPoints, [{ path: "src/a.ts" }]);
  assert.deepEqual(view.links, [
    { sourceArea: "src", targetArea: "lib", path: "src/a.ts", line: 1, target: "lib/token.ts" },
  ]);
  assert.deepEqual((await call("facet_overview", { area: "src" })).documents, []);
  write("lib/token.ts", "export function newName() {}");
  assert.deepEqual((await call("facet_search", { query: "newName" })).results, []);
  commit();
  assert.equal((await call(INDEX_STATUS_TOOL)).state, "stale");
  const stale = await client.callTool(search);
  assert.equal(stale.isError, true);
  assert.match(JSON.stringify(stale.content), /REFRESH_REQUIRED/);
  await refresh(config);
  assert.deepEqual((await call("facet_search", { query: "verify", path: "lib" })).results, []);
});

test("MCP rejects invalid limits, extra settings and paths outside the checkout", async (t) => {
  const { root, data, write, commit } = fixture(t);
  write("sample.ts", "const example=true;");
  commit();
  const config = loadConfig({ FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data });
  await refresh(config);
  const { client } = await connect(t, config);
  for (const args of [
    { limit: 21 },
    { limit: 0 },
    { path: "../a" },
    { path: "/etc" },
    { path: "C:\\outside" },
    { url: "example" },
    { query: "  " },
  ]) {
    const result = await client.callTool({
      name: "facet_search",
      arguments: { query: "example", ...args },
    });
    assert.equal(result.isError, true);
  }
});

test("large tool responses keep complete records and flag truncation", async () => {
  const text = '"'.repeat(3000);
  const results = Array.from({ length: 20 }, (_, i) => ({
    text,
    startLine: i + 1,
    endLine: i + 1,
  }));
  const result = await respond(() => ({ results, mode: "full-text" }));
  assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 60_000);
  const payload = result.structuredContent;
  assert.ok(payload);
  assert.equal(payload.truncated, true);
  const kept = z.array(z.unknown()).parse(payload.results);
  assert.ok(kept.length > 0 && kept.length < 20);
  assert.deepEqual(kept, results.slice(0, kept.length));
  assert.equal(JSON.stringify(payload), resultSchema.parse(result).content[0]?.text);
});

test("all five MCP tools serve saved files and withhold stale results until refresh", async (t) => {
  const { root, data, write } = folderFixture(t);
  write("src/cart.ts", 'import { total } from "@/price";\nexport const cart = total(3);');
  write("lib/price.ts", "export function total(n: number) {return n;}");
  write("docs/taxes.md", "# Tax\nPrices include tax.");
  write("tsconfig.json", '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["lib/*"]}}}');
  write("package.json", '{"main":"src/cart.ts"}');
  write("private/hidden.md", "private tax");
  const env = { FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data, FACET_EXCLUDE: "private" };
  const config = loadConfig(env);
  const { client, call } = await connect(t, config);
  const initial = await call(INDEX_STATUS_TOOL);
  assert.equal(initial.state, "missing");
  assert.equal(initial.sourceMode, "filesystem");
  await refresh(config);
  const current = await call(INDEX_STATUS_TOOL);
  assert.equal(current.state, "current");
  assert.equal(current.currentSnapshot, current.indexedSnapshot);
  assert.equal(current.indexedCommit, null);
  const code = await call("facet_find_symbol", { name: "total" });
  const imports = await call("facet_dependencies", { path: "src/cart.ts" });
  const view = await call("facet_overview");
  const text = await call("facet_search", { query: "tax" });
  for (const result of [code, imports, view, text]) {
    assert.equal(result.sourceMode, "filesystem");
    assert.equal(result.snapshot, current.indexedSnapshot);
    assert.equal(result.generation, current.generation);
    assert.equal(result.commit, null);
  }
  assert.equal(text.mode, "full-text");
  assert.deepEqual(z.array(z.object({ path: z.string() })).parse(text.results), [
    { path: "docs/taxes.md" },
  ]);
  assert.deepEqual(z.array(z.object({ path: z.string() })).parse(code.results), [
    { path: "lib/price.ts" },
  ]);
  assert.deepEqual(z.array(z.object({ target: z.string() })).parse(imports.results), [
    { target: "lib/price.ts" },
  ]);
  assert.deepEqual(view.entryPoints, [{ path: "src/cart.ts" }]);
  write("lib/price.ts", "export function price(n: number) {return n;}");
  const request = { name: "facet_find_symbol", arguments: { name: "total" } };
  const stale = await client.callTool(request);
  assert.equal(stale.isError, true);
  assert.match(JSON.stringify(stale.content), /REFRESH_REQUIRED/);
  assert.equal((await call(INDEX_STATUS_TOOL)).state, "stale");
  await refresh(config);
  assert.deepEqual((await call("facet_find_symbol", { name: "total" })).results, []);
  const updated = await call("facet_find_symbol", { name: "price" });
  assert.notEqual(updated.snapshot, current.indexedSnapshot);
  assert.equal(z.array(z.unknown()).parse(updated.results).length, 1);
  write("new.ts", "export const extra = 1;");
  assert.equal((await client.callTool(request)).isError, true);
  await refresh(config);
  assert.equal((await call(INDEX_STATUS_TOOL)).state, "current");
  unlinkSync(join(root, "new.ts"));
  assert.equal((await call(INDEX_STATUS_TOOL)).state, "stale");
});

test("a running server switches from saved files to committed Git content after initialization", async (t) => {
  const { root, data, write, commit } = fixture(t);
  write("item.ts", "export const tracked = 1;");
  const sha = commit();
  renameSync(join(root, ".git"), data + "-git");
  write("item.ts", "export const working = 2;");
  const config = loadConfig({ FACET_REPOSITORY_PATH: root, FACET_DATA_DIRECTORY: data });
  await refresh(config);
  const { client, call } = await connect(t, config);
  assert.equal((await call("facet_search", { query: "working" })).sourceMode, "filesystem");
  renameSync(data + "-git", join(root, ".git"));
  const switched = await call(INDEX_STATUS_TOOL);
  assert.equal(switched.sourceMode, "git");
  assert.equal(switched.state, "incompatible");
  const old = await client.callTool({ name: "facet_search", arguments: { query: "working" } });
  assert.equal(old.isError, true);
  await refresh(config);
  assert.deepEqual((await call("facet_search", { query: "working" })).results, []);
  assert.equal((await call("facet_search", { query: "tracked" })).commit, sha);
});
