import { randomUUID } from "node:crypto";

import { FacetError } from "../errors.ts";
import { publish, readGeneration, withWriter } from "../store/sqlite.ts";

import { extract } from "./extract.ts";
import { headCommit, readSnapshot } from "./git.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Generation } from "../store/sqlite.ts";

export interface RefreshResult {
  generation: Generation;
  changed: boolean;
  durationMs: number;
}

export function refresh(config: FacetConfig, force = false): Promise<RefreshResult> {
  const start = performance.now();
  const { repositoryPath, databasePath, fingerprint, exclusions } = config;
  return withWriter(databasePath, (db) => {
    const commit = headCommit(repositoryPath);
    const previous = readGeneration(db);
    if (!force && previous?.commit === commit && previous.fingerprint === fingerprint) {
      return { generation: previous, changed: false, durationMs: performance.now() - start };
    }
    const snapshot = readSnapshot(repositoryPath, commit, exclusions);
    const files = extract(snapshot.files);
    const coverage = {
      files: files.length,
      passages: 0,
      symbols: 0,
      dependencies: 0,
      skipped: snapshot.skipped,
    };
    for (const file of files) {
      coverage.passages += file.passages.length;
      coverage.symbols += file.symbols.length;
      coverage.dependencies += file.dependencies.length;
    }
    const generation = {
      id: randomUUID(),
      commit,
      fingerprint,
      publishedAt: new Date().toISOString(),
      coverage,
    };
    publish(db, files, generation, () => {
      if (commit !== headCommit(repositoryPath)) {
        throw new FacetError("HEAD changed. Run facet refresh again.", "HEAD_CHANGED");
      }
    });
    return { generation, changed: true, durationMs: performance.now() - start };
  });
}
