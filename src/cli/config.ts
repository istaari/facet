import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { z } from "zod";

import { FacetError } from "../errors.ts";
import { checkoutRoot } from "../indexer/git.ts";
import { isRepositoryPath } from "../paths.ts";
import { modelConfig, type Models } from "../provider/config.ts";

export class ConfigError extends FacetError {
  constructor(message: string) {
    super(message, "CONFIG_ERROR");
  }
}

const localPath = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes("\0"));

export interface FacetConfig {
  repositoryPath: string;
  dataDirectory: string;
  databasePath: string;
  exclusions: string[];
  fingerprint: string;
  models: Models | undefined;
}

function canonicalPath(path: string): string {
  let current = resolve(path);
  const missing: string[] = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      throw new ConfigError("Invalid data directory.");
    }
    missing.unshift(basename(current));
    current = parent;
  }
  return join(realpathSync(current), ...missing);
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): FacetConfig {
  const repo = localPath.safeParse(env.FACET_REPOSITORY_PATH);
  const data = localPath.safeParse(env.FACET_DATA_DIRECTORY);
  if (!repo.success || !data.success) {
    throw new ConfigError("Set FACET_REPOSITORY_PATH and FACET_DATA_DIRECTORY.");
  }
  const repositoryPath = checkoutRoot(repo.data);
  const dataDirectory = canonicalPath(data.data);
  const diff = relative(repositoryPath, dataDirectory);
  if (!isAbsolute(diff) && diff !== ".." && !diff.startsWith(".." + sep)) {
    throw new ConfigError("Choose a data directory outside the checkout.");
  }
  const exclusions = env.FACET_EXCLUDE
    ? [...new Set(env.FACET_EXCLUDE.split(",").map((s) => s.trim()))].sort((a, b) =>
        a.localeCompare(b, "en"),
      )
    : [];
  if (!exclusions.every(isRepositoryPath)) {
    throw new ConfigError("Use repository-relative paths in FACET_EXCLUDE.");
  }
  const databasePath = join(dataDirectory, "facet-" + digest(repositoryPath), "index.sqlite");
  const models = modelConfig(env);
  const settings = {
    version: 1,
    repositoryPath,
    exclusions,
    embedding: models?.identity,
    scan: models?.scan,
  };
  const fingerprint = digest(JSON.stringify(settings));
  return { repositoryPath, dataDirectory, databasePath, exclusions, fingerprint, models };
}
