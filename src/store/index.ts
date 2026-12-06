/**
 * Repository index storage port.
 *
 * Responsibility: store one active generation for a checkout and keep the
 * vector, full-text, symbol, and dependency data for that generation in sync.
 * See the building block view in `docs/architecture.md`.
 */
export interface RepositoryIndexStore {
  /** Absolute path to the SQLite database for the configured checkout. */
  readonly databasePath: string;
  /** Release the database connection and its file handles. */
  close(): void;
}
