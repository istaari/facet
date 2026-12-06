/**
 * Hosted model adapter port.
 *
 * Responsibility: embed documents and queries and rerank candidate passages.
 * Validate provider responses and apply time and retry limits. The embedding
 * operation and the reranking operation are configured independently.
 */
export interface ModelProvider {
  /** Embed one batch of document or query text. */
  embed(inputs: readonly string[]): Promise<readonly (readonly number[])[]>;
  /** Return a relevance score for each passage against the query. */
  rerank(query: string, passages: readonly string[]): Promise<readonly number[]>;
}
