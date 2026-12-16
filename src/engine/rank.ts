import { FacetError } from "../errors.ts";
import { sensitive } from "../provider/config.ts";
import { ProviderError } from "../provider/index.ts";

import { hits, lexical } from "./lookup.ts";

import type { ModelProvider } from "../provider/index.ts";
import type { Hit } from "./lookup.ts";
import type Database from "better-sqlite3";

interface Scored {
  id: number;
  score: number;
}

function top(items: Scored[], limit: number): number[] {
  items.sort((a, b) => b.score - a.score || a.id - b.id);
  return items.slice(0, limit).map((item) => item.id);
}

function exact(
  db: Database.Database,
  vector: Float32Array,
  path: string | undefined,
  limit: number,
): number[] {
  const sql = `SELECT v.id,v.data FROM vectors v JOIN passages p USING(id)
    WHERE (@path IS NULL OR p.path=@path OR (p.path>=@path||'/' AND p.path<@path||'0'))`;
  const params = { path: path ?? null };
  const scores: Scored[] = [];
  const query = db.prepare<typeof params, { id: number; data: Buffer }>(sql);
  for (const { id, data } of query.iterate(params)) {
    if (data.byteLength !== vector.byteLength) {
      throw new FacetError("Invalid vector. Run facet rebuild.");
    }
    // Both operands are unit vectors, so the dot product is cosine similarity.
    const values = new Float32Array(data.buffer, data.byteOffset, vector.length);
    let score = 0;
    for (let i = 0; i < values.length; i++) {
      score += (values[i] ?? 0) * (vector[i] ?? 0);
    }
    scores.push({ id, score });
  }
  return top(scores, limit);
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

export function candidates(db: Database.Database, input: SearchInput): Hit[] {
  const { query, path, limit, vector } = input;
  const count = vector ? Math.max(limit * 3, 40) : limit;
  const ids = lexical(db, query, path, count);
  if (!vector) {
    return hits(db, ids);
  }
  const nearest = exact(db, vector, path, count);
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
