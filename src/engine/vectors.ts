import { FacetError } from "../errors.ts";
import { inPath } from "../paths.ts";

import type { Generation } from "../store/sqlite.ts";
import type Database from "better-sqlite3";

interface Matrix {
  generation: string;
  values: Float32Array;
  ids: Float64Array;
  paths: string[];
}

interface Row {
  id: number;
  path: string;
  data: Buffer;
}
interface Score {
  id: number;
  value: number;
}

const CACHE_BYTES = 128 * 1024 * 1024;

function rows(db: Database.Database): Iterable<Row> {
  return db
    .prepare<[], Row>(
      "SELECT v.id,v.data,p.path FROM vectors v JOIN passages p USING(id) ORDER BY v.id",
    )
    .iterate();
}

function vector(data: Buffer, size: number): Float32Array {
  if (data.byteLength !== size * 4) {
    throw new FacetError("Invalid vector. Run facet rebuild.");
  }
  return new Float32Array(data.buffer, data.byteOffset, size);
}

function load(db: Database.Database, generation: Generation): Matrix | undefined {
  const embedding = generation.embedding;
  if (
    !embedding ||
    embedding.count * embedding.dimensions * 4 > CACHE_BYTES ||
    embedding.count > 100_000
  ) {
    return;
  }
  const { count, dimensions } = embedding;
  const values = new Float32Array(count * dimensions);
  const ids = new Float64Array(count);
  const paths: string[] = [];
  for (const row of rows(db)) {
    const index = paths.length;
    if (index >= count) {
      throw new FacetError("Unexpected vector count. Run facet rebuild.");
    }
    values.set(vector(row.data, dimensions), index * dimensions);
    ids[index] = row.id;
    paths.push(row.path);
  }
  if (paths.length !== count) {
    throw new FacetError("Missing vectors. Run facet rebuild.");
  }
  return { generation: generation.id, values, ids, paths };
}

// Document and query vectors have unit length. Keep only the best k scores.
function score(query: Float32Array, values: Float32Array, offset: number): number {
  let value = 0;
  for (let j = 0; j < query.length; j++) {
    value += (query[j] as number) * (values[offset + j] as number);
  }
  return value;
}

function offer(best: Score[], limit: number, id: number, value: number): void {
  const last = best[limit - 1];
  // The scan visits equal scores in ascending passage ID order.
  if (last && last.value >= value) {
    return;
  }
  let index = best.length;
  while (index > 0 && (best[index - 1]?.value ?? 0) < value) {
    index--;
  }
  best.splice(index, 0, { id, value });
  if (best.length > limit) {
    best.pop();
  }
}

export class VectorIndex {
  private matrix: Matrix | undefined;

  nearest(
    db: Database.Database,
    generation: Generation,
    query: Float32Array,
    path: string | undefined,
    limit: number,
  ): number[] {
    if (this.matrix?.generation !== generation.id) {
      this.matrix = load(db, generation);
    }
    const best: Score[] = [];
    const matrix = this.matrix;
    if (matrix) {
      const { ids, values, paths } = matrix;
      for (let i = 0; i < ids.length; i++) {
        if (path && !inPath(paths[i] as string, path)) {
          continue;
        }
        offer(best, limit, ids[i] as number, score(query, values, i * query.length));
      }
    } else {
      for (const row of rows(db)) {
        if (!path || inPath(row.path, path)) {
          offer(best, limit, row.id, score(query, vector(row.data, query.length), 0));
        }
      }
    }
    return best.map((item) => item.id);
  }
}
