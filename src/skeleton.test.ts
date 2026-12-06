import assert from "node:assert/strict";
import { test } from "node:test";

import type { RepositoryIndexStore } from "./store/index.ts";

// Smoke test: prove the test runner, the TypeScript loader, and the module
// resolution all work before any feature adds behavior.
test("the store port describes a database path and a close operation", () => {
  const stub: RepositoryIndexStore = {
    databasePath: ":memory:",
    close: () => {},
  };

  assert.equal(stub.databasePath, ":memory:");
  assert.equal(typeof stub.close, "function");
});
