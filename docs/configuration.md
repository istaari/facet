# Configure Facet

Start with the [quick start](../README.md#quick-start). The commands below assume a source build. For the installed package, replace `node dist/cli/index.js` with `facet`.

## Checkout and storage

| Setting | Example | What to use |
| --- | --- | --- |
| `FACET_REPOSITORY_PATH` | `/home/me/projects/shop` | The root of one local Git checkout with at least one commit |
| `FACET_DATA_DIRECTORY` | `/home/me/.local/share/facet` | A private directory outside the checkout |

The data directory can hold indexes for several checkouts. Facet uses the checkout path to select the database. Start one server per checkout.

Run `node dist/cli/index.js refresh` after a commit, pull or branch switch. A refresh skips a current index. Use `node dist/cli/index.js rebuild` to parse all files and request fresh embeddings. Check the indexed commit and skipped files with `node dist/cli/index.js status`.

The [MCP client](../README.md#connect-an-mcp-client) can start `node /absolute/path/to/facet/dist/server/stdio.js` or `node /absolute/path/to/facet/dist/cli/index.js serve`. Keep the full `dist` directory and installed dependencies together. Standard output carries MCP messages only. Use the same paths, exclusions and model settings for the CLI and server.

## Tool inputs and results

| Task | MCP tool | Example arguments |
| --- | --- | --- |
| Check the commit and coverage | `facet_index_status` | `{}` |
| Search code and docs | `facet_search` | `{"query":"openIndexStore","path":"src"}` |
| Find an exact definition | `facet_find_symbol` | `{"name":"openIndexStore"}` |
| List direct importers | `facet_dependencies` | `{"path":"src/store/sqlite.ts","direction":"incoming"}` |
| Explore an area | `facet_overview` | `{"area":"src"}` |

- Use paths relative to the checkout with `/` separators. A search or symbol lookup can filter by file or directory. Symbol names are case-sensitive.
- Line numbers start at 1. Ranges include both ends. For imports, the line identifies the importing file.
- Use `incoming` for direct importers and `outgoing` (the default) for a file's dependencies. Facet follows static imports and re-exports. It uses relative paths and root `tsconfig.json` aliases. Ambiguous imports stay unresolved. Dynamic imports, `require` calls and workspace package mappings are outside this analysis.
- Use a top-level directory name for `area` in `facet_overview`. Use `.` for files at the root. The overview lists areas, documents, declared entry points and cross-area imports.
- The optional `limit` is 1 through 20. For the overview, the limit applies to each list. The server can shorten lists to keep the encoded response within 60,000 bytes. If `truncated` is true, narrow the query or path.

## Control what leaves the checkout

Set `FACET_EXCLUDE` to comma-separated, repository-relative files or directories, for example `private,fixtures/restricted.md`. These are literal paths. Exclusions apply before Facet reads the blobs. Restart the server after a configuration change and run `refresh`. The index contains source text. Use a private local directory.

By default Facet makes no model requests. The MCP client still receives evidence. Only enable hosted search for a project whose text can go to the selected endpoints. The embedding service receives committed passage text and search queries. The reranker receives the query and up to 20 passages. The server never takes a provider endpoint from an MCP call or a repository file.

### Optional hosted search

Supply credentials through the local environment. Use a complete HTTPS URL for each operation. The two operations can use different providers.

| Variable | Purpose |
| --- | --- |
| `FACET_EMBEDDING_URL`, `FACET_EMBEDDING_MODEL`, `FACET_EMBEDDING_API_KEY` | Embedding endpoint, exact model ID and bearer credential |
| `FACET_EMBEDDING_DIMENSIONS` | Expected vector length from 1 through 4096 |
| `FACET_RERANK_URL`, `FACET_RERANK_MODEL`, `FACET_RERANK_API_KEY` | Optional reranking operation for a vector index |
| `FACET_SECRET_SCAN` | Defaults to `true`. Withholds passages and queries that match a private key header or selected credential patterns. |

The scanner is a limited check. It can miss secrets. Exclude sensitive files before indexing. Withheld passages can still appear in local full-text results.

The embedding endpoint must accept `{model, input}` and return `data` with one `{index, embedding}` per input. The reranker must accept `{model, query, documents, top_n}` and return `results` with one `{index, relevance_score}` per document. Both use zero-based indexes. See the [tested provider contract](../src/provider/provider.test.ts).

## Diagnose a result

| Symptom | Action |
| --- | --- |
| `missing`, `stale` or `incompatible` | Check the paths and model settings. Run `refresh` in the same environment. |
| `BUSY` | Wait for the active refresh to finish. A stopped process releases the lock. |
| `full-text` when embeddings are configured | Read `warnings`. Check the credential, model and dimensions. |
| `hybrid` when reranking is configured | The fused ranking is available. Check for a reranker warning or withheld input. |
| A refresh failed | Fix the reported cause and retry. The last complete generation remains intact. For damaged storage, use a fresh private data directory. |
