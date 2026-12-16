import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { FacetError } from "../errors.ts";

import type { Models, Operation } from "./config.ts";

const MAX_BYTES = 8 * 1024 * 1024;
const index = z.number().int().nonnegative();
const embeddings = z.object({
  model: z.string().optional(),
  data: z.array(z.object({ index, embedding: z.array(z.number()) })),
});
const ranking = z.object({ results: z.array(z.object({ index, relevance_score: z.number() })) });

export class ProviderError extends FacetError {
  constructor(reason: string) {
    super("Model operation failed (" + reason + ").", "PROVIDER_" + reason);
  }
}

async function decode(response: Response): Promise<unknown> {
  if (!response.body) {
    throw new ProviderError("EMPTY");
  }
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  let size = 0;
  let record = await reader.read();
  while (!record.done) {
    const value: unknown = record.value;
    if (!(value instanceof Uint8Array)) {
      throw new ProviderError("INVALID");
    }
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new ProviderError("SIZE");
    }
    chunks.push(value);
    record = await reader.read();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString()) as unknown;
  } catch {
    throw new ProviderError("INVALID");
  }
}

function normalize(values: number[], dimensions: number): Float32Array {
  if (values.length !== dimensions) {
    throw new ProviderError("DIMENSIONS");
  }
  const length = Math.hypot(...values);
  if (!Number.isFinite(length) || length === 0) {
    throw new ProviderError("INVALID");
  }
  return Float32Array.from(values, (value) => value / length);
}

function ordered<T extends { index: number }>(values: T[], count: number): T[] {
  if (values.length !== count) {
    throw new ProviderError("COUNT");
  }
  values.sort((a, b) => a.index - b.index);
  if (values.some((item, i) => item.index !== i)) {
    throw new ProviderError("INDEX");
  }
  return values;
}

async function checkFailure(response: Response): Promise<void> {
  await response.body?.cancel();
  if (response.status !== 429 && response.status < 500) {
    throw new ProviderError("REJECTED");
  }
}

function checkRetry(error: unknown, signal: AbortSignal, attempt: number): void {
  if (signal.aborted) {
    throw new ProviderError("TIMEOUT");
  }
  if (error instanceof ProviderError) {
    throw error;
  }
  if (attempt) {
    throw new ProviderError("NETWORK");
  }
}

export class ModelProvider {
  constructor(
    readonly models: Models,
    private readonly send: typeof fetch = fetch,
  ) {}

  private async request(op: Operation, payload: unknown, signal: AbortSignal): Promise<unknown> {
    if (!op.key) {
      throw new ProviderError("CREDENTIALS");
    }
    const headers = { "content-type": "application/json", authorization: "Bearer " + op.key };
    const options: RequestInit = {
      method: "POST",
      redirect: "error",
      signal,
      headers,
      body: JSON.stringify(payload),
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt) {
          await delay(80, undefined, { signal });
        }
        const response = await this.send(op.url, options);
        if (response.ok) {
          return await decode(response);
        }
        await checkFailure(response);
      } catch (error) {
        checkRetry(error, signal, attempt);
      }
    }
    throw new ProviderError("UNAVAILABLE");
  }

  async embed(
    input: readonly string[],
    signal = AbortSignal.timeout(15_000),
  ): Promise<Float32Array[]> {
    const op = this.models.embedding;
    const raw = await this.request(op, { model: op.model, input }, signal);
    const result = embeddings.safeParse(raw);
    if (!result.success || (result.data.model !== undefined && result.data.model !== op.model)) {
      throw new ProviderError("INVALID");
    }
    return ordered(result.data.data, input.length).map((item) =>
      normalize(item.embedding, this.models.dimensions),
    );
  }

  async rerank(query: string, documents: string[], signal: AbortSignal): Promise<number[]> {
    const op = this.models.rerank;
    if (!op) {
      throw new ProviderError("CONFIG");
    }
    const body = { model: op.model, query, documents, top_n: documents.length };
    const result = ranking.safeParse(await this.request(op, body, signal));
    if (!result.success) {
      throw new ProviderError("INVALID");
    }
    return ordered(result.data.results, documents.length).map((item) => item.relevance_score);
  }
}
