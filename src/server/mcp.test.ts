import assert from "node:assert/strict";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";

import { createFacetServer, INDEX_STATUS_TOOL } from "./mcp.ts";

const toolResultSchema = z.object({
  content: z.array(z.object({ type: z.string() })).min(1),
});

test("the server lists and answers the index status tool", async () => {
  const server = createFacetServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "facet-test-client", version: "0.0.0" });

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  try {
    const { tools } = await client.listTools();
    assert.ok(tools.some((tool) => tool.name === INDEX_STATUS_TOOL));

    const result = await client.callTool({ name: INDEX_STATUS_TOOL, arguments: {} });
    const { content } = toolResultSchema.parse(result);
    assert.equal(content[0]?.type, "text");
  } finally {
    await client.close();
  }
});
