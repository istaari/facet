import { chmodSync, existsSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { dirname } from "node:path";

import Database from "better-sqlite3";
import { z } from "zod";

import { FacetError } from "../errors.ts";
import { revisionSchema } from "../indexer/source.ts";
import { areaOf } from "../paths.ts";

import type { IndexedFile, Passage } from "../indexer/extract.ts";
import type { RepositoryIndexStore } from "./index.ts";

export class Fts5UnavailableError extends FacetError {
  constructor() {
    super("Install a build of better-sqlite3 that enables FTS5.");
  }
}

export interface Store extends RepositoryIndexStore {
  db: Database.Database;
}

const count = z.number().int().nonnegative();
const coverageFields = {
  files: count,
  passages: count,
  symbols: count,
  dependencies: count,
  skipped: z.record(z.string(), count),
};
export interface StoredVector {
  digest: string;
  data: Buffer;
}
const embeddingFields = {
  identity: z.string().length(64),
  model: z.string(),
  dimensions: count.min(1).max(4096),
  count,
};
const generationFields = {
  embedding: z.object(embeddingFields).optional(),
  id: z.uuid(),
  fingerprint: z.string().length(64),
  publishedAt: z.iso.datetime(),
  coverage: z.object(coverageFields),
};
const generationSchema = z.object(generationFields).and(revisionSchema);
export type Generation = z.infer<typeof generationSchema>;

const schema = `
 CREATE TABLE IF NOT EXISTS generation (id INTEGER PRIMARY KEY CHECK(id=1), record TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY, area TEXT NOT NULL, entry INTEGER NOT NULL, markdown INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS area_files ON files(area,path);
 CREATE TABLE IF NOT EXISTS passages(id INTEGER PRIMARY KEY,path TEXT NOT NULL REFERENCES files,
   startLine INTEGER NOT NULL,endLine INTEGER NOT NULL,name TEXT,text TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS passage_path ON passages(path,startLine);
 CREATE VIRTUAL TABLE IF NOT EXISTS passage_fts USING fts5(path,name,text,content='passages',content_rowid='id');
 CREATE TABLE IF NOT EXISTS symbols(name TEXT NOT NULL,kind TEXT NOT NULL,path TEXT NOT NULL REFERENCES files,
   startLine INTEGER NOT NULL,endLine INTEGER NOT NULL,exported INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS named ON symbols(name,path,startLine);
 CREATE TABLE IF NOT EXISTS dependencies(path TEXT NOT NULL REFERENCES files,line INTEGER NOT NULL,
   kind TEXT NOT NULL,specifier TEXT NOT NULL,status TEXT NOT NULL,target TEXT REFERENCES files);
 CREATE INDEX IF NOT EXISTS outgoing ON dependencies(path,line);
 CREATE INDEX IF NOT EXISTS incoming ON dependencies(target,path,line);
 CREATE TABLE IF NOT EXISTS vectors(id INTEGER PRIMARY KEY REFERENCES passages, digest TEXT NOT NULL, data BLOB NOT NULL);
 CREATE INDEX IF NOT EXISTS by_digest ON vectors(digest);
 PRAGMA user_version = 2;
`;

function initialize(db: Database.Database): void {
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  const version = db.pragma("user_version", { simple: true });
  if (version !== 0 && version !== 1 && version !== 2) {
    throw new FacetError("The index schema is incompatible. Use a new data directory.");
  }
  if (version === 2) {
    return;
  }
  try {
    db.transaction(() => {
      if (version === 0) {
        db.exec("DROP TABLE IF EXISTS passage_fts");
      }
      db.exec(schema);
    })();
  } catch (error) {
    if (error instanceof Database.SqliteError && error.message.includes("no such module: fts5")) {
      throw new Fts5UnavailableError();
    }
    throw error;
  }
}

export function openIndexStore(databasePath: string, readonly = false): Store {
  const db = new Database(databasePath, { readonly, timeout: 1500 });
  try {
    if (readonly) {
      db.pragma("mmap_size = 67108864");
    } else {
      initialize(db);
    }
    return {
      db,
      databasePath,
      close: () => {
        db.close();
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

export function readGeneration(db: Database.Database): Generation | undefined {
  const version = db.pragma("user_version", { simple: true });
  if (version !== 2 && version !== 1) {
    return undefined;
  }
  const row = db.prepare<[], { record: string }>("SELECT record FROM generation WHERE id=1").get();
  return row ? generationSchema.parse(JSON.parse(row.record)) : undefined;
}

function insertFiles(
  db: Database.Database,
  files: IndexedFile[],
  vectors: Map<Passage, StoredVector>,
): void {
  const vector = db.prepare("INSERT INTO vectors VALUES(?,?,?)");
  const file = db.prepare("INSERT INTO files VALUES(?,?,?,?)");
  const passage = db.prepare(
    "INSERT INTO passages(path,startLine,endLine,name,text) VALUES(?,?,?,?,?)",
  );
  const symbol = db.prepare("INSERT INTO symbols VALUES(?,?,?,?,?,?)");
  const edge = db.prepare("INSERT INTO dependencies VALUES(?,?,?,?,?,?)");
  for (const item of files) {
    file.run(item.path, areaOf(item.path), Number(item.entry), Number(item.markdown));
  }
  for (const { path, passages, symbols, dependencies } of files) {
    for (const part of passages) {
      const { lastInsertRowid } = passage.run(
        path,
        part.startLine,
        part.endLine,
        part.name,
        part.text,
      );
      const row = vectors.get(part);
      if (row) {
        vector.run(lastInsertRowid, row.digest, row.data);
      }
    }
    for (const item of symbols) {
      symbol.run(item.name, item.kind, path, item.startLine, item.endLine, Number(item.exported));
    }
    for (const link of dependencies) {
      edge.run(path, link.line, link.kind, link.specifier, link.status, link.target);
    }
  }
}

export function publish(
  db: Database.Database,
  files: IndexedFile[],
  generation: Generation,
  validate: () => void,
  vectors = new Map<Passage, StoredVector>(),
): void {
  const record = JSON.stringify(generationSchema.parse(generation));
  db.transaction(() => {
    db.exec(`INSERT INTO passage_fts(passage_fts) VALUES('delete-all');
      DELETE FROM vectors; DELETE FROM dependencies; DELETE FROM symbols; DELETE FROM passages; DELETE FROM files;`);
    insertFiles(db, files, vectors);
    db.exec("INSERT INTO passage_fts(rowid,path,name,text) SELECT id,path,name,text FROM passages");
    db.prepare("INSERT OR REPLACE INTO generation VALUES(1,?)").run(record);
    validate();
  }).immediate();
}

function ensurePrivatePath(path: string): void {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new FacetError("The index path must not be a symbolic link.");
  }
}

export function openReader(path: string): Store | undefined {
  if (!existsSync(path)) {
    return undefined;
  }
  ensurePrivatePath(dirname(path));
  ensurePrivatePath(path);
  return openIndexStore(path, true);
}

export async function withWriter<T>(
  path: string,
  work: (db: Database.Database) => T | Promise<T>,
): Promise<T> {
  const folder = dirname(path);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (realpathSync(folder) !== folder) {
    throw new FacetError("Invalid index directory.");
  }
  chmodSync(folder, 0o700);
  ensurePrivatePath(path);
  const lockPath = path + ".lock";
  ensurePrivatePath(lockPath);
  // A separate SQLite lock survives a long build and is released even on process death.
  const lock = new Database(lockPath, { timeout: 0 });
  try {
    try {
      lock.exec("BEGIN IMMEDIATE");
    } catch (error) {
      if (error instanceof Database.SqliteError && error.code === "SQLITE_BUSY") {
        throw new FacetError("A refresh is already running.", "BUSY");
      }
      throw error;
    }
    const store = openIndexStore(path);
    try {
      chmodSync(path, 0o600);
      return await work(store.db);
    } finally {
      store.close();
    }
  } finally {
    lock.close();
  }
}
