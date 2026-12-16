import { createHash } from "node:crypto";

import { z } from "zod";

import { FacetError } from "../errors.ts";

const operationSchema = z.object({
  url: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password && !url.search && !url.hash;
    }),
  model: z.string().trim().min(1).max(256),
  key: z
    .string()
    .regex(/^[!-~]{1,4096}$/)
    .optional(),
});
export type Operation = z.infer<typeof operationSchema>;

export interface Models {
  embedding: Operation;
  rerank: Operation | undefined;
  dimensions: number;
  scan: boolean;
  identity: string;
}

function operation(env: NodeJS.ProcessEnv, prefix: string): Operation | undefined {
  const url = env[prefix + "_URL"];
  const model = env[prefix + "_MODEL"];
  const key = env[prefix + "_API_KEY"];
  if (url === undefined && model === undefined && key === undefined) {
    return undefined;
  }
  const parsed = operationSchema.safeParse({ url, model, key });
  if (!parsed.success) {
    throw new FacetError(
      "Check the HTTPS URL, model and credential settings for " + prefix + ".",
      "CONFIG_ERROR",
    );
  }
  return parsed.data;
}

export function modelConfig(env: NodeJS.ProcessEnv): Models | undefined {
  const embedding = operation(env, "FACET_EMBEDDING");
  const rerank = operation(env, "FACET_RERANK");
  const size = env.FACET_EMBEDDING_DIMENSIONS;
  if (!embedding && !rerank && size === undefined) {
    return undefined;
  }
  const dimensions = z.coerce.number().int().min(1).max(4096).safeParse(size);
  const scan = z.enum(["true", "false"]).default("true").safeParse(env.FACET_SECRET_SCAN);
  if (!embedding || !dimensions.success || !scan.success) {
    throw new FacetError(
      "Set an embedding URL, model and dimensions (1–4096). FACET_SECRET_SCAN takes true or false.",
      "CONFIG_ERROR",
    );
  }
  const identity = createHash("sha256")
    .update(JSON.stringify([embedding.url, embedding.model, dimensions.data, "text-v1"]))
    .digest("hex");
  return { embedding, rerank, dimensions: dimensions.data, scan: scan.data === "true", identity };
}

export function sensitive(text: string): boolean {
  return (
    /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(text) ||
    /\b(?:api[_-]?key|password|access[_-]?token|secret)\b["']?\s{0,16}[:=]\s{0,16}["'][^"'\s]{8,}/i.test(
      text,
    )
  );
}
