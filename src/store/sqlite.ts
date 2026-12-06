import Database from "better-sqlite3";

import type { RepositoryIndexStore } from "./index.ts";

/** Raised when the SQLite build does not include the FTS5 module. */
export class Fts5UnavailableError extends Error {
  constructor(options?: { cause?: unknown }) {
    super(
      "The SQLite build does not include FTS5. Install a build of better-sqlite3 that enables FTS5.",
      options,
    );
    this.name = "Fts5UnavailableError";
  }
}

// Probe FTS5 on a temporary table so the failure surfaces at open time with a
// clear message, not later when the first search runs.
function assertFts5Available(database: Database.Database): void {
  try {
    database.exec("CREATE VIRTUAL TABLE temp.facet_fts5_probe USING fts5(probe)");
    database.exec("DROP TABLE temp.facet_fts5_probe");
  } catch (cause) {
    throw new Fts5UnavailableError({ cause });
  }
}

/**
 * Open the repository index database and create the full-text search table.
 *
 * Use `:memory:` for tests. The caller owns the returned store and must call
 * `close()` to release the connection.
 */
export function openIndexStore(databasePath: string): RepositoryIndexStore {
  const database = new Database(databasePath);
  database.pragma("journal_mode = WAL");
  assertFts5Available(database);
  database.exec("CREATE VIRTUAL TABLE IF NOT EXISTS passage_fts USING fts5(path, name, text)");

  return {
    databasePath,
    close: (): void => {
      database.close();
    },
  };
}
