/** Only fixed, source-free messages may cross the CLI and MCP boundaries. */
export class FacetError extends Error {
  constructor(
    message: string,
    readonly code = "INDEX_ERROR",
  ) {
    super(message);
    this.name = "FacetError";
  }
}

export function publicError(error: unknown): FacetError {
  return error instanceof FacetError
    ? error
    : new FacetError(
        "Cannot read or update the index. Check Git, local files and permissions, then run facet refresh.",
      );
}
