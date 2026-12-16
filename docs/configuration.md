# Configure Facet

Start with the [quick start](../README.md#quick-start). The commands below assume a source build. For the installed package, replace `node dist/cli/index.js` with `facet`.

## Project and storage

| Setting | Example | What to use |
| --- | --- | --- |
| `FACET_REPOSITORY_PATH` | `/home/me/projects/shop` | A Git checkout root or a local folder without Git |
| `FACET_DATA_DIRECTORY` | `/home/me/.local/share/facet` | A private directory outside the project |

The data directory can hold several indexes. Facet uses the resolved project path to select the database. Start one server per project. A GitHub URL must be cloned locally first.

### Automatic source selection

The CLI and MCP server use the same rules. No mode flag is required. Run `node dist/cli/index.js status` or call `facet_index_status` to check `sourceMode`, freshness and coverage.

| `sourceMode` | Selected input | Status fields |
| --- | --- | --- |
| `git` | Committed files at `HEAD`. Uncommitted and untracked files stay out of the index. | `currentCommit` and `indexedCommit` |
| `filesystem` | Eligible files saved on disk. Git is optional. Unsaved editor buffers are unavailable. | `currentSnapshot` and `indexedSnapshot` |

A Git checkout needs a commit. Select the root, including for a linked worktree. Facet reports an error for a subdirectory inside a checkout, invalid Git metadata or a missing Git executable in Git mode. It never switches to working files to recover from a Git error.

In filesystem mode, Facet scans TypeScript, JavaScript, JSX, TSX and Markdown. Root `package.json` and `tsconfig.json` supply metadata for entry points and imports. Facet skips symbolic links, nested Git repositories, binary files, generated code, common dependency and build folders, and files larger than 1 MiB. Use `FACET_EXCLUDE` for private paths. Filesystem mode does not apply `.gitignore` patterns.

Each filesystem result has `commit: null` and a SHA-256 `snapshot` value. The digest identifies the selected paths and contents, including project metadata. It cannot restore earlier versions. The `mode` field still describes retrieval, for example `full-text`.

Run `node dist/cli/index.js refresh` after changing the Git commit or saving changes in filesystem mode. An unchanged snapshot skips parsing and embedding. Use `node dist/cli/index.js rebuild` to force both. If you initialize Git in an indexed folder, make the first commit and refresh. The running server detects the switch and rejects the old index.

The [MCP client](../README.md#connect-an-mcp-client) can start `node /absolute/path/to/facet/dist/server/stdio.js` or `node /absolute/path/to/facet/dist/cli/index.js serve`. Keep the full `dist` directory and installed dependencies together. Standard output carries MCP messages only. Use the same paths, exclusions and model settings for the CLI and server.

## Tool inputs and results

| Task | MCP tool | Example arguments |
| --- | --- | --- |
| Check the source mode and coverage | `facet_index_status` | `{}` |
| Search code and docs | `facet_search` | `{"query":"openIndexStore","path":"src"}` |
| Find an exact definition | `facet_find_symbol` | `{"name":"openIndexStore"}` |
| List direct importers | `facet_dependencies` | `{"path":"src/store/sqlite.ts","direction":"incoming"}` |
| Explore an area | `facet_overview` | `{"area":"src"}` |

- Use paths relative to the project with `/` separators. A search or symbol lookup can filter by file or directory. Symbol names are case-sensitive.
- Line numbers start at 1. Ranges include both ends. For imports, the line identifies the importing file.
- Use `incoming` for direct importers and `outgoing` (the default) for a file's dependencies. Facet follows static imports and re-exports. It uses relative paths and root `tsconfig.json` aliases. Ambiguous imports stay unresolved. Dynamic imports, `require` calls and workspace package mappings are outside this analysis.
- Use a top-level directory name for `area` in `facet_overview`. Use `.` for files at the root. The overview lists areas, documents, declared entry points and cross-area imports.
- The optional `limit` is 1 through 20. For the overview, the limit applies to each list. The server can shorten lists to keep the encoded response within 60,000 bytes. If `truncated` is true, narrow the query or path.

## Control what leaves the project

Set `FACET_EXCLUDE` to comma-separated, project-relative files or directories, for example `private,fixtures/restricted.md`. These are literal paths. Exclusions apply before Facet reads file contents. Restart the server after a configuration change and run `refresh`. The index contains source text. Use a private local directory.

By default Facet makes no model requests. The MCP client still receives evidence. Only enable hosted search for a project whose text can go to the selected endpoints. The embedding service receives eligible passage text and search queries. This includes saved local files in filesystem mode. The reranker receives the query and up to 20 passages. The server never takes a provider endpoint from an MCP call or a repository file.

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
| `SOURCE_CHANGED` or `HEAD_CHANGED` | Wait until the files or commit stop changing. Run `refresh` again. |
| `BUSY` | Wait for the active refresh to finish. A stopped process releases the lock. |
| `full-text` when embeddings are configured | Read `warnings`. Check the credential, model and dimensions. |
| `hybrid` when reranking is configured | The fused ranking is available. Check for a reranker warning or withheld input. |
| A refresh failed | Fix the reported cause and retry. The last complete generation remains intact. For damaged storage, use a fresh private data directory. |
