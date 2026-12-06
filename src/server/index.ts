/**
 * MCP server host port.
 *
 * Responsibility: discover and dispatch tools, validate input, enforce checkout
 * scope, time limits, and result limits, and convert errors to structured
 * responses over the stdio transport.
 */
export interface McpServerHost {
  /** Connect the stdio transport and serve tool calls until the client exits. */
  start(): Promise<void>;
}
