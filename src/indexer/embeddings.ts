import { createHash } from "node:crypto";

import { sensitive } from "../provider/config.ts";
import { ProviderError } from "../provider/index.ts";

import type { ModelProvider } from "../provider/index.ts";
import type { Generation, StoredVector } from "../store/sqlite.ts";
import type { IndexedFile, Passage } from "./extract.ts";
import type Database from "better-sqlite3";

interface Group {
  digest: string;
  text: string;
  parts: Passage[];
}

function groups(files: IndexedFile[], scan: boolean): Map<string, Group> {
  const values = new Map<string, Group>();
  for (const file of files) {
    for (const part of file.passages) {
      if (scan && sensitive(part.text)) {
        continue;
      }
      const digest = createHash("sha256").update(part.text).digest("hex");
      const group = values.get(digest);
      if (group) {
        group.parts.push(part);
      } else {
        values.set(digest, { digest, text: part.text, parts: [part] });
      }
    }
  }
  return values;
}

async function embedBatch(
  provider: ModelProvider,
  batch: Group[],
  target: Map<Passage, StoredVector>,
): Promise<void> {
  const vectors = await provider.embed(batch.map((group) => group.text));
  for (const [i, group] of batch.entries()) {
    const vector = vectors[i];
    if (!vector) {
      throw new ProviderError("COUNT");
    }
    const stored = {
      digest: group.digest,
      data: Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength),
    };
    for (const part of group.parts) {
      target.set(part, stored);
    }
  }
}

export async function documentVectors(
  db: Database.Database,
  files: IndexedFile[],
  provider: ModelProvider,
  previous?: Generation,
): Promise<Map<Passage, StoredVector>> {
  const result = new Map<Passage, StoredVector>();
  const reuse = previous?.embedding?.identity === provider.models.identity;
  const lookup = db.prepare<[string], StoredVector>(
    "SELECT digest,data FROM vectors WHERE digest=? LIMIT 1",
  );
  let batch: Group[] = [];
  let length = 0;
  for (const group of groups(files, provider.models.scan).values()) {
    const existing = reuse ? lookup.get(group.digest) : undefined;
    if (existing?.data.byteLength === provider.models.dimensions * 4) {
      for (const part of group.parts) {
        result.set(part, existing);
      }
      continue;
    }
    if (batch.length === 16 || length + group.text.length > 24_000) {
      await embedBatch(provider, batch, result);
      batch = [];
      length = 0;
    }
    batch.push(group);
    length += group.text.length;
  }
  if (batch.length) {
    await embedBatch(provider, batch, result);
  }
  return result;
}
