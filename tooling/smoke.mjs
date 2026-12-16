import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import manifest from "../package.json" with { type: "json" };

const data = mkdtempSync(join(tmpdir(), "facet-smoke-"));
const env = {
  PATH: process.env.PATH,
  FACET_REPOSITORY_PATH: process.cwd(),
  FACET_DATA_DIRECTORY: data,
};
const installed = process.argv[2];
const command = installed ?? process.execPath;
const cli = installed ? [] : ["dist/cli/index.js"];

async function smoke(args) {
  const client = new Client({ name: "facet-smoke", version: "1" });
  const transport = new StdioClientTransport({ command, args, env });
  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.version, manifest.version);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 5);
    const result = await client.callTool({
      name: "facet_search",
      arguments: { query: "openIndexStore" },
    });
    assert.ok(!result.isError);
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

try {
  execFileSync(command, [...cli, "refresh"], { env });
  if (!installed) {
    await smoke(["dist/server/stdio.js"]);
  }
  await smoke([...cli, "serve"]);
  process.stdout.write("MCP version, discovery, search and validation passed.\n");
} finally {
  rmSync(data, { recursive: true, force: true });
}
