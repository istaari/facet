#!/usr/bin/env node
import { parseArgs } from "node:util";

import { status } from "../engine/status.ts";
import { FacetError, publicError } from "../errors.ts";

import { loadConfig } from "./config.ts";

const HELP_TEXT = `Facet — repository evidence service

Usage:
  facet <command> [options]

Commands:
  refresh   Index Git HEAD or the saved files in a plain folder.
  rebuild   Force a new index even if the current one is fresh.
  status    Report source mode, freshness and coverage as JSON.
  serve     Start the MCP server over stdio.

Options:
  -h, --help    Show this help text.

Configuration (environment):
  FACET_REPOSITORY_PATH     Root of a Git checkout or a local folder.
  FACET_DATA_DIRECTORY      Local data directory outside the project.
  FACET_EXCLUDE             Optional comma-separated paths to skip.
`;

export async function runCli(argv: readonly string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } },
  });
  const command = positionals[0];
  if (values.help === true || command === undefined) {
    process.stdout.write(HELP_TEXT);
    return;
  }
  if (positionals.length !== 1) {
    throw new FacetError("Expected one command. Run facet --help.");
  }
  switch (command) {
    case "status":
      process.stdout.write(JSON.stringify(status(loadConfig())) + "\n");
      return;
    case "refresh":
    case "rebuild": {
      const { refresh } = await import("../indexer/index.ts");
      const result = await refresh(loadConfig(), command === "rebuild");
      process.stdout.write(JSON.stringify(result) + "\n");
      return;
    }
    case "serve": {
      const { startStdioServer } = await import("../server/mcp.ts");
      await startStdioServer();
      return;
    }
    default:
      throw new FacetError("Unknown command. Run facet --help.");
  }
}

try {
  await runCli(process.argv.slice(2));
} catch (error) {
  const usage =
    error instanceof TypeError &&
    "code" in error &&
    String(error.code).startsWith("ERR_PARSE_ARGS");
  process.stderr.write(
    (usage ? "Invalid option. Run facet --help." : publicError(error).message) + "\n",
  );
  process.exitCode = 1;
}
