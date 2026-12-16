#!/usr/bin/env node
import { publicError } from "../errors.ts";

import { startStdioServer } from "./mcp.ts";

try {
  await startStdioServer();
} catch (error) {
  process.stderr.write(publicError(error).message + "\n");
  process.exitCode = 1;
}
