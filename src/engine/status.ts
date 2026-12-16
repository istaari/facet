import { sameRevision } from "../indexer/source.ts";
import { openReader, readGeneration } from "../store/sqlite.ts";

import { trackRevision } from "./head.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Revision } from "../indexer/source.ts";
import type { Generation } from "../store/sqlite.ts";

export type Freshness = "missing" | "stale" | "incompatible" | "current";

export function freshness(
  config: FacetConfig,
  current: Revision,
  generation?: Generation,
): Freshness {
  if (!generation) {
    return "missing";
  }
  if (
    generation.sourceMode !== current.sourceMode ||
    generation.fingerprint !== config.fingerprint
  ) {
    return "incompatible";
  }
  return sameRevision(generation, current) ? "current" : "stale";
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

export function status(
  config: FacetConfig,
  current = trackRevision(config)(),
): Record<string, unknown> {
  const store = openReader(config.databasePath);
  try {
    const generation = store ? readGeneration(store.db) : undefined;
    const state = freshness(config, current, generation);
    return {
      state,
      sourceMode: current.sourceMode,
      currentCommit: current.commit,
      ...(current.sourceMode === "filesystem"
        ? {
            currentSnapshot: current.snapshot,
            indexedSnapshot: generation?.sourceMode === "filesystem" ? generation.snapshot : null,
          }
        : {}),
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
