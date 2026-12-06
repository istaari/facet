/**
 * Retrieval engine port.
 *
 * Responsibility: run hybrid search, exact symbol lookup, dependency lookup,
 * and repository overview, and build source-grounded tool results from one
 * consistent generation.
 */
export interface RetrievalEngine {
  /** Run a hybrid search for the query and return source-grounded results. */
  search(query: string): Promise<unknown>;
}
