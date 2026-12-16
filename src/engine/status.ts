import { headCommit } from "../indexer/git.ts";
import { openReader, readGeneration } from "../store/sqlite.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Generation } from "../store/sqlite.ts";

export type Freshness = "missing" | "stale" | "incompatible" | "current";

export function freshness(
  config: FacetConfig,
  currentCommit: string,
  generation?: Generation,
): Freshness {
  if (!generation) {
    return "missing";
  }
  if (generation.fingerprint !== config.fingerprint) {
    return "incompatible";
  }
  return generation.commit === currentCommit ? "current" : "stale";
}

export function scaleWarning(generation: Generation): string | undefined {
  if (
    generation.coverage.passages > 10_000 ||
    (generation.embedding &&
      generation.embedding.count * generation.embedding.dimensions > 32 * 1024 * 1024)
  ) {
    return "Beyond the benchmark size. Measure latency and consider a specialized vector index.";
  }
  return undefined;
}

export function status(config: FacetConfig): Record<string, unknown> {
  const currentCommit = headCommit(config.repositoryPath);
  const store = openReader(config.databasePath);
  try {
    const generation = store ? readGeneration(store.db) : undefined;
    const state = freshness(config, currentCommit, generation);
    return {
      state,
      currentCommit,
      indexedCommit: generation?.commit ?? null,
      generation: generation?.id ?? null,
      publishedAt: generation?.publishedAt ?? null,
      coverage: generation?.coverage ?? null,
      embedding: generation?.embedding ?? null,
      warning: generation ? scaleWarning(generation) : undefined,
      indexed: Boolean(generation),
      ...(state === "current" ? {} : { message: "Run facet refresh." }),
    };
  } finally {
    store?.close();
  }
}
