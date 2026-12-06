#!/usr/bin/env node
import { startStdioServer } from "./mcp.ts";

// Dedicated process entry so an MCP client can start the server directly over
// stdio, separate from the developer-facing CLI.
await startStdioServer();
