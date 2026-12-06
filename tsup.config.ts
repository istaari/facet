import { defineConfig, type Options } from "tsup";

// Build the developer CLI and the MCP stdio server as two standalone Node
// executables. Keep better-sqlite3 external because it is a native addon and
// cannot be bundled; its prebuilt binary loads from node_modules at runtime.
const options: Options = {
  entry: {
    "cli/index": "src/cli/index.ts",
    "server/stdio": "src/server/stdio.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node22",
  splitting: false,
  clean: true,
  external: ["better-sqlite3"],
};

export default defineConfig(options);
