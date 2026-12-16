import { sensitive } from "../provider/config.ts";
import { ProviderError } from "../provider/index.ts";

import { hits, lexical } from "./lookup.ts";

import type { ModelProvider } from "../provider/index.ts";
import type { Generation } from "../store/sqlite.ts";
import type { Hit } from "./lookup.ts";
import type { VectorIndex } from "./vectors.ts";
import type Database from "better-sqlite3";

interface Scored {
  id: number;
  score: number;
}

function top(items: Scored[], limit: number): number[] {
  items.sort((a, b) => b.score - a.score || a.id - b.id);
  return items.slice(0, limit).map((item) => item.id);
}

export function fuse(lists: number[][], limit: number): number[] {
  const scores = new Map<number, number>();
  for (const list of lists) {
    for (const [rank, id] of list.entries()) {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (61 + rank));
    }
  }
  return top(
    Array.from(scores, ([id, score]) => ({ id, score })),
    limit,
  );
}

export interface SearchInput {
  query: string;
  path: string | undefined;
  limit: number;
  vector: Float32Array | undefined;
}

export function candidates(
  db: Database.Database,
  input: SearchInput,
  vectors: VectorIndex,
  generation: Generation,
): Hit[] {
  const { query, path, limit, vector } = input;
  const count = vector ? Math.max(limit * 3, 40) : limit;
  const ids = lexical(db, query, path, count);
  if (!vector) {
    return hits(db, ids);
  }
  const nearest = vectors.nearest(db, generation, vector, path, count);
  return hits(db, fuse([ids, nearest], Math.min(20, limit * 2)));
}

export async function queryVector(
  provider: ModelProvider,
  query: string,
  signal: AbortSignal,
  warnings: string[],
): Promise<Float32Array | undefined> {
  if (provider.models.scan && sensitive(query)) {
    warnings.push("QUERY_WITHHELD");
    return;
  }
  try {
    const vectors = await provider.embed([query], signal);
    return vectors[0];
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
    warnings.push("EMBEDDING_" + error.code);
    return;
  }
}

export async function reranked(
  provider: ModelProvider,
  query: string,
  items: Hit[],
  signal: AbortSignal,
  warnings: string[],
): Promise<Hit[] | undefined> {
  if (!provider.models.rerank || !items.length) {
    return;
  }
  const texts = items.map((hit) => hit.text);
  if (provider.models.scan && texts.some(sensitive)) {
    warnings.push("RERANK_WITHHELD");
    return;
  }
  try {
    const scores = await provider.rerank(query, texts, signal);
    return items
      .map((hit, i) => ({ hit, score: scores[i] ?? 0 }))
      .sort((a, b) => b.score - a.score)
      .map((item) => item.hit);
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
    warnings.push("RERANK_" + error.code);
    return;
  }
}
