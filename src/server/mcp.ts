import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

/** Tool name for the index status capability from the MCP tool capabilities table. */
export const INDEX_STATUS_TOOL = "facet_index_status";

// A fixed, source-free status record. Later features replace this with the real
// generation, freshness, and coverage data read from the index.
function buildPlaceholderStatus(): string {
  return JSON.stringify({
    indexed: false,
    message: "No index is published yet. Run a refresh with the Facet CLI.",
  });
}

/** Create the Facet MCP server and register its tools. */
export function createFacetServer(): McpServer {
  const server = new McpServer({ name: "facet", version: "0.0.0" });

  server.registerTool(
    INDEX_STATUS_TOOL,
    {
      title: "Get index status",
      description: "Report the current and indexed commit, freshness, and coverage.",
      inputSchema: {},
    },
    () => ({
      content: [{ type: "text", text: buildPlaceholderStatus() }],
    }),
  );

  return server;
}

/** Start the server on the stdio transport and serve until the client exits. */
export async function startStdioServer(): Promise<void> {
  const server = createFacetServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
