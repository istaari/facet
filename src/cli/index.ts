#!/usr/bin/env node
import { parseArgs } from "node:util";

import { startStdioServer } from "../server/mcp.ts";

import { ConfigError, loadConfig } from "./config.ts";

const HELP_TEXT = `Facet — repository evidence service

Usage:
  facet <command> [options]

Commands:
  status    Report the index status for the configured checkout.
  serve     Start the MCP server over stdio.

Options:
  -h, --help    Show this help text.

Configuration (environment):
  FACET_REPOSITORY_PATH     Path to the Git checkout to index.
  FACET_DATA_DIRECTORY      Writable local directory for Facet data.
`;

function reportStatus(): number {
  const config = loadConfig();
  process.stdout.write(
    `No index is published yet for ${config.repositoryPath}. Run a refresh to build one.\n`,
  );
  return 0;
}

/** Run the Facet CLI and return the process exit code. */
export async function runCli(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } },
  });

  const command = positionals[0];

  if (values.help === true || command === undefined) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  switch (command) {
    case "status":
      return reportStatus();
    case "serve":
      await startStdioServer();
      return 0;
    default:
      process.stderr.write(`Unknown command: ${command}\n\n${HELP_TEXT}`);
      return 1;
  }
}

try {
  process.exitCode = await runCli(process.argv.slice(2));
} catch (error) {
  const message =
    error instanceof ConfigError ? error.message : `Unexpected error: ${String(error)}`;
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
