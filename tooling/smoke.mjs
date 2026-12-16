import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import manifest from "../package.json" with { type: "json" };

const data = mkdtempSync(join(tmpdir(), "facet-smoke-"));
const checkout = {
  PATH: process.env.PATH,
  FACET_REPOSITORY_PATH: process.cwd(),
  FACET_DATA_DIRECTORY: data,
};
const installed = process.argv[2];
const command = installed ?? process.execPath;
const cli = installed ? [] : ["dist/cli/index.js"];

async function smoke(args, env, sourceMode) {
  const client = new Client({ name: "facet-smoke", version: "1" });
  const transport = new StdioClientTransport({ command, args, env });
  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.version, manifest.version);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 5);
    const status = await client.callTool({ name: "facet_index_status", arguments: {} });
    assert.equal(status.structuredContent?.sourceMode, sourceMode);
    assert.equal(status.structuredContent.state, "current");
    const result = await client.callTool({
      name: "facet_search",
      arguments: { query: "openIndexStore" },
    });
    assert.ok(!result.isError);
    assert.equal(result.structuredContent.sourceMode, sourceMode);
    if (sourceMode === "filesystem") {
      assert.equal(result.structuredContent.commit, null);
      assert.match(result.structuredContent.snapshot, /^[0-9a-f]{64}$/);
    }
    assert.ok(result.structuredContent.results.some((item) => item.path === "src/store/sqlite.ts"));
    const invalid = await client.callTool({
      name: "facet_search",
      arguments: { query: "x", path: "../outside" },
    });
    assert.equal(invalid.isError, true);
  } finally {
    await client.close();
  }
}

async function checkProject(env, sourceMode) {
  execFileSync(command, [...cli, "refresh"], { env });
  if (!installed) {
    await smoke(["dist/server/stdio.js"], env, sourceMode);
  }
  await smoke([...cli, "serve"], env, sourceMode);
}

try {
  await checkProject(checkout, "git");
  const folder = join(data, "plain");
  mkdirSync(join(folder, "src/store"), { recursive: true });
  writeFileSync(join(folder, "src/store/sqlite.ts"), "export function openIndexStore() {}");
  const plain = {
    // The installed CLI needs node on PATH for its shebang. The build can run with no Git or PATH.
    PATH: installed ? process.env.PATH : "",
    FACET_REPOSITORY_PATH: folder,
    FACET_DATA_DIRECTORY: join(data, "local-index"),
  };
  await checkProject(plain, "filesystem");
  process.stdout.write(
    "Git and filesystem MCP version, discovery, search and validation passed.\n",
  );
} finally {
  rmSync(data, { recursive: true, force: true });
}
