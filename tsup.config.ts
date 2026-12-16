import { defineConfig, type Options } from "tsup";

// Separate entry points keep the compiler out of status and server startup.
// Keep better-sqlite3 external because it is a native addon and
// cannot be bundled; its prebuilt binary loads from node_modules at runtime.
const options: Options = {
  entry: {
    "cli/index": "src/cli/index.ts",
    "server/stdio": "src/server/stdio.ts",
  },
  format: ["esm"],
  platform: "node",
  target: "node22",
  splitting: true,
  clean: true,
  external: ["better-sqlite3"],
};

export default defineConfig(options);
