import { FacetError, publicError } from "../errors.ts";

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

type Payload = Record<string, unknown>;

function message(structuredContent: Payload): CallToolResult {
  return {
    structuredContent,
    content: [{ type: "text", text: JSON.stringify(structuredContent) }],
  };
}

function fits(result: CallToolResult): boolean {
  // Reserve room for the JSON-RPC envelope. Both representations count.
  return Buffer.byteLength(JSON.stringify(result)) <= 60_000;
}

function bounded(data: Payload): CallToolResult {
  const result = message(data);
  if (fits(result)) {
    return result;
  }
  const lists = Object.entries(data).filter(
    (item): item is [string, unknown[]] => Array.isArray(item[1]) && item[0] !== "warnings",
  );
  let upper = Math.max(0, ...lists.map(([, items]) => items.length));
  let lower = 1;
  let best: CallToolResult | undefined;
  while (lower <= upper) {
    const count = Math.floor((lower + upper) / 2);
    const subset: Payload = { ...data, truncated: true };
    for (const [key, items] of lists) {
      subset[key] = items.slice(0, count);
    }
    const candidate = message(subset);
    if (fits(candidate)) {
      best = candidate;
      lower = count + 1;
    } else {
      upper = count - 1;
    }
  }
  if (!best) {
    throw new FacetError("The result is too large. Narrow the request.", "RESULT_TOO_LARGE");
  }
  return best;
}

export async function respond(run: () => Payload | Promise<Payload>): Promise<CallToolResult> {
  const start = performance.now();
  try {
    const data = await run();
    return bounded({ ...data, durationMs: performance.now() - start });
  } catch (error) {
    const { code, message: description } = publicError(error);
    return { ...message({ error: { code, message: description } }), isError: true };
  }
}
