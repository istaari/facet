import { randomUUID } from "node:crypto";

import { FacetError } from "../errors.ts";
import { ModelProvider } from "../provider/index.ts";
import { publish, readGeneration, withWriter } from "../store/sqlite.ts";

import { documentVectors } from "./embeddings.ts";
import { extract } from "./extract.ts";
import { FilesystemSource } from "./filesystem.ts";
import { headCommit, readSnapshot } from "./git.ts";
import { sameRevision, sourceMode } from "./source.ts";

import type { FacetConfig } from "../cli/config.ts";
import type { Generation } from "../store/sqlite.ts";
import type { Snapshot } from "./files.ts";
import type { Revision } from "./source.ts";

export interface RefreshResult {
  generation: Generation;
  changed: boolean;
  durationMs: number;
}

interface SourceSnapshot {
  revision: Revision;
  read: () => Snapshot;
  validate: () => void;
}

function capture({ repositoryPath: root, exclusions }: FacetConfig): SourceSnapshot {
  if (sourceMode(root) === "git") {
    const commit = headCommit(root);
    return {
      revision: { sourceMode: "git", commit },
      read: () => readSnapshot(root, commit, exclusions),
      validate: () => {
        if (commit !== headCommit(root)) {
          throw new FacetError("HEAD changed. Run facet refresh again.", "HEAD_CHANGED");
        }
      },
    };
  }
  const source = new FilesystemSource(root, exclusions);
  const { snapshot, files, skipped } = source.read();
  return {
    revision: { sourceMode: "filesystem", commit: null, snapshot },
    read: () => ({ files, skipped }),
    validate: () => {
      if (sourceMode(root) !== "filesystem" || source.revision() !== snapshot) {
        throw new FacetError("Project files changed. Run facet refresh again.", "SOURCE_CHANGED");
      }
    },
  };
}

export function refresh(
  config: FacetConfig,
  force = false,
  send: typeof fetch = fetch,
): Promise<RefreshResult> {
  const start = performance.now();
  const { databasePath, fingerprint } = config;
  return withWriter(databasePath, async (db) => {
    const source = capture(config);
    const previous = readGeneration(db);
    if (
      !force &&
      previous?.fingerprint === fingerprint &&
      sameRevision(previous, source.revision)
    ) {
      return { generation: previous, changed: false, durationMs: performance.now() - start };
    }
    const snapshot = source.read();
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
    const models = config.models;
    const compatible = force ? undefined : previous;
    const vectors = models
      ? await documentVectors(db, files, new ModelProvider(models, send), compatible)
      : undefined;
    const embedding = models
      ? {
          identity: models.identity,
          model: models.embedding.model,
          dimensions: models.dimensions,
          count: vectors?.size ?? 0,
        }
      : undefined;
    const generation = {
      embedding,
      id: randomUUID(),
      ...source.revision,
      fingerprint,
      publishedAt: new Date().toISOString(),
      coverage,
    };
    publish(db, files, generation, source.validate, vectors);
    return { generation, changed: true, durationMs: performance.now() - start };
  });
}
