/**
 * Indexing pipeline port.
 *
 * Responsibility: select the commit and eligible files, extract passages,
 * symbols, and direct module relationships, obtain document embeddings, and
 * validate and publish one complete generation.
 */
export interface Indexer {
  /** Build or refresh the index for the checkout's current `HEAD`. */
  refresh(): Promise<void>;
}
