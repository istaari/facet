import { FacetError } from "../errors.ts";
import { headCommit } from "../indexer/git.ts";
import { openReader, readGeneration } from "../store/sqlite.ts";

import { dependencies, hits, lexical, overview, symbols } from "./lookup.ts";
import { freshness } from "./status.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Generation } from "../store/sqlite.ts";
import type Database from "better-sqlite3";

function snapshot<T>(
  config: FacetConfig,
  read: (db: Database.Database, generation: Generation) => T,
): T {
  const current = headCommit(config.repositoryPath);
  const store = openReader(config.databasePath);
  if (!store) {
    throw new FacetError("Index missing. Run facet refresh.", "REFRESH_REQUIRED");
  }
  try {
    return store.db.transaction(() => {
      const generation = readGeneration(store.db);
      const state = freshness(config, current, generation);
      if (!generation || state !== "current") {
        throw new FacetError(`Index ${state}. Run facet refresh.`, "REFRESH_REQUIRED");
      }
      return read(store.db, generation);
    })();
  } finally {
    store.close();
  }
}

function citation(generation: Generation): {
  commit: string;
  generation: string;
  coverage: Generation["coverage"];
} {
  return { commit: generation.commit, generation: generation.id, coverage: generation.coverage };
}

export class RetrievalEngine {
  constructor(private readonly config: FacetConfig) {}

  search(query: string, path?: string, limit = 5): Record<string, unknown> {
    return snapshot(this.config, (db, generation) => {
      const results = hits(db, lexical(db, query, path, limit));
      return { ...citation(generation), mode: "full-text", results };
    });
  }

  symbols(name: string, path?: string, limit = 10): Record<string, unknown> {
    return snapshot(this.config, (db, generation) => ({
      ...citation(generation),
      mode: "local",
      results: symbols(db, name, path, limit),
    }));
  }

  dependencies(
    path: string,
    direction: "incoming" | "outgoing",
    limit = 20,
  ): Record<string, unknown> {
    return snapshot(this.config, (db, generation) => ({
      ...citation(generation),
      mode: "local",
      direction,
      results: dependencies(db, path, direction, limit),
    }));
  }

  overview(area?: string, limit = 20): Record<string, unknown> {
    return snapshot(this.config, (db, generation) => ({
      ...citation(generation),
      mode: "local",
      ...overview(db, area, limit),
    }));
  }
}
