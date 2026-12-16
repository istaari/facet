import { statSync } from "node:fs";

import { FacetError } from "../errors.ts";
import { openReader, readGeneration } from "../store/sqlite.ts";

import { trackHead } from "./head.ts";
import { freshness } from "./status.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Generation, Store } from "../store/sqlite.ts";
import type Database from "better-sqlite3";

export class IndexReader {
  private readonly head: () => string;
  private store: Store | undefined;
  private identity: string | undefined;

  constructor(private readonly config: FacetConfig) {
    this.head = trackHead(config.repositoryPath);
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
    const current = this.head();
    const db = this.connection();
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
