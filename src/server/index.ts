import { publicError } from "../errors.ts";

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

type Payload = Record<string, unknown>;

export async function respond(run: () => Payload | Promise<Payload>): Promise<CallToolResult> {
  const start = performance.now();
  try {
    const data = await run();
    const structuredContent = { ...data, durationMs: performance.now() - start };
    return {
      structuredContent,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    };
  } catch (error) {
    const { code, message } = publicError(error);
    const structuredContent = { error: { code, message } };
    return {
      isError: true,
      structuredContent,
      content: [{ type: "text", text: JSON.stringify(structuredContent) }],
    };
  }
}
