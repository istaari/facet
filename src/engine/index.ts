import { ModelProvider } from "../provider/index.ts";

import { dependencies, overview, symbols, type Hit } from "./lookup.ts";
import { candidates, queryVector, reranked } from "./rank.ts";
import { IndexReader } from "./reader.ts";
import { scaleWarning } from "./status.ts";
import { VectorIndex } from "./vectors.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Revision } from "../indexer/source.ts";
import type { Generation } from "../store/sqlite.ts";

function citation(generation: Generation): Revision & {
  generation: string;
  coverage: Generation["coverage"];
} {
  const { id, coverage, sourceMode, commit } = generation;
  const meta = { generation: id, coverage };
  return sourceMode === "git"
    ? { ...meta, sourceMode, commit }
    : { ...meta, sourceMode, commit, snapshot: generation.snapshot };
}

export type SearchResponse = ReturnType<typeof citation> & {
  results: Hit[];
  mode: "full-text" | "hybrid" | "hybrid-reranked";
  warnings: string[];
  providerMs: number;
};

export class RetrievalEngine {
  private readonly provider: ModelProvider | undefined;
  private readonly reader: IndexReader;
  private readonly vectors = new VectorIndex();

  constructor(config: FacetConfig, send: typeof fetch = fetch) {
    this.reader = new IndexReader(config);
    if (config.models) {
      this.provider = new ModelProvider(config.models, send);
    }
  }

  status(): Record<string, unknown> {
    return this.reader.status();
  }

  close(): void {
    this.reader.close();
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
      this.reader.snapshot(() => undefined);
      const start = performance.now();
      vector = await queryVector(provider, query, deadline, warnings);
      providerMs += performance.now() - start;
    }
    const input = { query, path, limit, vector };
    const { meta, items, warning } = this.reader.snapshot((db, generation) => ({
      warning: scaleWarning(generation),
      meta: citation(generation),
      items: candidates(db, input, this.vectors, generation),
    }));
    if (warning) {
      warnings.push(warning);
    }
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
    return this.reader.snapshot((db, generation) => ({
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
    return this.reader.snapshot((db, generation) => ({
      ...citation(generation),
      mode: "local",
      direction,
      results: dependencies(db, path, direction, limit),
    }));
  }

  overview(area?: string, limit = 20): Record<string, unknown> {
    return this.reader.snapshot((db, generation) => ({
      ...citation(generation),
      mode: "local",
      ...overview(db, area, limit),
    }));
  }
}
