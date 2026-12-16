import { statSync } from "node:fs";

import { FacetError } from "../errors.ts";
import { openReader, readGeneration } from "../store/sqlite.ts";

import { trackRevision } from "./head.ts";
import { freshness, status } from "./status.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Generation, Store } from "../store/sqlite.ts";
import type Database from "better-sqlite3";

export class IndexReader {
  private readonly current: ReturnType<typeof trackRevision>;
  private store: Store | undefined;
  private identity: string | undefined;

  constructor(private readonly config: FacetConfig) {
    this.current = trackRevision(config);
  }

  status(): Record<string, unknown> {
    return status(this.config, this.current());
  }

  private connection(): Database.Database {
    const path = this.config.databasePath;
    const info = statSync(path, { throwIfNoEntry: false, bigint: true });
    const identity = info ? `${info.dev}:${info.ino}` : undefined;
    if (this.identity !== identity) {
      this.close();
      this.store = openReader(path);
      this.identity = this.store ? identity : undefined;
    }
    if (!this.store) {
      throw new FacetError("Index missing. Run facet refresh.", "REFRESH_REQUIRED");
    }
    return this.store.db;
  }

  snapshot<T>(read: (db: Database.Database, generation: Generation) => T): T {
    const db = this.connection();
    const current = this.current();
    return db.transaction(() => {
      const generation = readGeneration(db);
      const state = freshness(this.config, current, generation);
      if (!generation || state !== "current") {
        throw new FacetError(`Index ${state}. Run facet refresh.`, "REFRESH_REQUIRED");
      }
      return read(db, generation);
    })();
  }

  close(): void {
    this.store?.close();
    this.store = undefined;
    this.identity = undefined;
  }
}
