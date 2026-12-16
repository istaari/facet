import { FacetError } from "../errors.ts";
import { headCommit } from "../indexer/git.ts";
import { ModelProvider } from "../provider/index.ts";
import { openReader, readGeneration } from "../store/sqlite.ts";

import { dependencies, overview, symbols, type Hit } from "./lookup.ts";
import { candidates, queryVector, reranked } from "./rank.ts";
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

export type SearchResponse = ReturnType<typeof citation> & {
  results: Hit[];
  mode: "full-text" | "hybrid" | "hybrid-reranked";
  warnings: string[];
  providerMs: number;
};

export class RetrievalEngine {
  private readonly provider: ModelProvider | undefined;

  constructor(
    private readonly config: FacetConfig,
    send: typeof fetch = fetch,
  ) {
    if (config.models) {
      this.provider = new ModelProvider(config.models, send);
    }
  }

  async search(
    query: string,
    path?: string,
    limit = 5,
    signal?: AbortSignal,
  ): Promise<SearchResponse> {
    const warnings: string[] = [];
    const provider = this.provider;
    const timeout = AbortSignal.timeout(4000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let providerMs = 0;
    let vector: Float32Array | undefined;
    if (provider) {
      // Do not send queries for stale or missing indexes. Never await a provider inside SQLite.
      snapshot(this.config, () => undefined);
      const start = performance.now();
      vector = await queryVector(provider, query, deadline, warnings);
      providerMs += performance.now() - start;
    }
    const input = { query, path, limit, vector };
    const { meta, items } = snapshot(this.config, (db, generation) => ({
      meta: citation(generation),
      items: candidates(db, input),
    }));
    let ranked: Hit[] | undefined;
    if (provider && vector) {
      const start = performance.now();
      ranked = await reranked(provider, query, items, deadline, warnings);
      providerMs += performance.now() - start;
    }
    const mode = vector ? "hybrid" : "full-text";
    return {
      ...meta,
      results: (ranked ?? items).slice(0, limit),
      mode: ranked ? "hybrid-reranked" : mode,
      warnings,
      providerMs,
    };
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
