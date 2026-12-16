import { FacetError } from "../errors.ts";

import type { Passage } from "../indexer/extract.ts";
import type Database from "better-sqlite3";

export interface Hit extends Passage {
  path: string;
}

export function lexical(
  db: Database.Database,
  query: string,
  path: string | undefined,
  limit: number,
): number[] {
  const words = [...new Set(query.match(/[\p{L}\p{N}]+/gu))].slice(0, 24);
  if (!words.length) {
    return [];
  }
  // Quoted tokens keep FTS operators in the query literal.
  const match = words.map((word) => '"' + word + '"').join(" OR ");
  const sql = `SELECT rowid AS id FROM passage_fts WHERE passage_fts MATCH @match
    AND (@path IS NULL OR path=@path OR (path>=@path||'/' AND path<@path||'0'))
    AND rank MATCH 'bm25(2.0,6.0,1.0)' ORDER BY rank LIMIT @limit`;
  const params = { match, path: path ?? null, limit };
  return db
    .prepare<typeof params, { id: number }>(sql)
    .all(params)
    .map((row) => row.id);
}

export function hits(db: Database.Database, ids: number[]): Hit[] {
  const row = db.prepare<[number], Hit>(
    "SELECT path,startLine,endLine,name,text FROM passages WHERE id=?",
  );
  return ids.map((id) => {
    const item = row.get(id);
    if (!item) {
      throw new FacetError("Incomplete index. Run facet rebuild.");
    }
    return item;
  });
}

export function symbols(
  db: Database.Database,
  name: string,
  path: string | undefined,
  limit: number,
): unknown[] {
  const sql = `SELECT name,kind,path,startLine,endLine,exported FROM symbols WHERE name=@name
    AND (@path IS NULL OR path=@path OR (path>=@path||'/' AND path<@path||'0'))
    ORDER BY path,startLine LIMIT @limit`;
  const params = { name, path: path ?? null, limit };
  return db
    .prepare<typeof params, { exported: number }>(sql)
    .all(params)
    .map((item) => ({ ...item, exported: Boolean(item.exported) }));
}

export function dependencies(
  db: Database.Database,
  path: string,
  direction: "incoming" | "outgoing",
  limit: number,
): unknown[] {
  if (!db.prepare("SELECT 1 FROM files WHERE path=?").get(path)) {
    throw new FacetError("Choose an indexed file.", "UNKNOWN_FILE");
  }
  const sql =
    direction === "incoming"
      ? "SELECT * FROM dependencies WHERE target=? ORDER BY path,line LIMIT ?"
      : "SELECT * FROM dependencies WHERE path=? ORDER BY line LIMIT ?";
  return db.prepare(sql).all(path, limit);
}

export function overview(
  db: Database.Database,
  area: string | undefined,
  limit: number,
): Record<string, unknown> {
  const scope = { area: area ?? null, limit };
  const areas = db
    .prepare(
      `SELECT area,count(*) AS files,min(path) AS example
    FROM files WHERE (@area IS NULL OR area=@area) GROUP BY area ORDER BY files DESC,area LIMIT @limit`,
    )
    .all(scope);
  if (area && !areas.length) {
    throw new FacetError("Choose an indexed area.", "UNKNOWN_AREA");
  }
  const documents = db
    .prepare(
      `SELECT f.path,p.name,p.startLine,p.endLine FROM files f
    JOIN passages p ON p.id=(SELECT id FROM passages WHERE path=f.path ORDER BY startLine LIMIT 1)
    WHERE f.markdown=1 AND (@area IS NULL OR f.area=@area) ORDER BY f.path LIMIT @limit`,
    )
    .all(scope);
  const entryPoints = db
    .prepare(
      `SELECT path FROM files WHERE entry=1 AND (@area IS NULL OR area=@area)
    ORDER BY path LIMIT @limit`,
    )
    .all(scope);
  const links = db
    .prepare(
      `SELECT origin.area AS sourceArea,dest.area AS targetArea,d.path,d.line,d.target
    FROM dependencies d JOIN files origin ON d.path=origin.path JOIN files dest ON d.target=dest.path
    WHERE origin.area<>dest.area AND (@area IS NULL OR origin.area=@area OR dest.area=@area)
    ORDER BY d.path,d.line LIMIT @limit`,
    )
    .all(scope);
  return { areas, documents, entryPoints, links };
}
