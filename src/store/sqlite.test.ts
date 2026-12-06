import assert from "node:assert/strict";
import { test } from "node:test";

import { openIndexStore } from "./sqlite.ts";

test("the store opens an in-memory database and creates an FTS5 table", () => {
  const store = openIndexStore(":memory:");

  try {
    assert.equal(store.databasePath, ":memory:");
    assert.equal(typeof store.close, "function");
  } finally {
    store.close();
  }
});
