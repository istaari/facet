# Facet

Facet gives coding agents a searchable index of one Git checkout. Search code and Markdown, find a definition, or follow an import. Each result identifies the commit that supplied the evidence.

Facet reads committed TypeScript and JavaScript, including JSX and TSX. Full-text search, symbol lookup, dependencies and the repository overview work locally. Hosted search is optional.

## Run locally

Install Git, Node.js 24 and pnpm 9.15.9. Run these commands in the Facet checkout. Set `FACET_REPOSITORY_PATH` to the root of the project you want to index. Keep the data directory outside that project.

```sh
pnpm install --frozen-lockfile
pnpm build

export FACET_REPOSITORY_PATH="$PWD"
export FACET_DATA_DIRECTORY="$HOME/.local/share/facet"

node dist/cli/index.js refresh
node dist/cli/index.js status
```

The first refresh creates an index for `HEAD`. Run `refresh` again after a commit or branch change. It skips a current index. Use `rebuild` to parse all files and request fresh embeddings. Uncommitted edits do not appear in results.

## Connect an MCP client

Start the server with `node /absolute/path/to/facet/dist/server/stdio.js` or `node /absolute/path/to/facet/dist/cli/index.js serve`. Keep the complete `dist` directory and installed dependencies together. The client starts the process. Standard output carries MCP messages only.

Use the same absolute paths and indexing settings for the CLI and the server. Start one server for each checkout.

<details>
<summary>Codex TOML example</summary>

```toml
[mcp_servers.facet]
command = "node"
args = ["/absolute/path/to/facet/dist/server/stdio.js"]

[mcp_servers.facet.env]
FACET_REPOSITORY_PATH = "/absolute/path/to/project"
FACET_DATA_DIRECTORY = "/absolute/path/to/local-data"
```

</details>

<details>
<summary>Claude Code JSON example</summary>

```json
{
  "mcpServers": {
    "facet": {
      "command": "node",
      "args": ["/absolute/path/to/facet/dist/server/stdio.js"],
      "env": {
        "FACET_REPOSITORY_PATH": "/absolute/path/to/project",
        "FACET_DATA_DIRECTORY": "/absolute/path/to/local-data"
      }
    }
  }
}
```

</details>

### Try a search

If you indexed Facet, ask the client to find `openIndexStore` and show which files import its module. Each path is relative to the checkout. Line numbers start at 1 and include both ends of the range.

| Tool | Example arguments | Result |
| --- | --- | --- |
| `facet_index_status` | `{}` | Current commit, indexed commit and coverage |
| `facet_search` | `{"query":"openIndexStore","path":"src","limit":5}` | Ranked passages with source and search mode |
| `facet_find_symbol` | `{"name":"openIndexStore"}` | Exact, case-sensitive definitions |
| `facet_dependencies` | `{"path":"src/store/sqlite.ts","direction":"incoming"}` | Direct imports and re-exports with source lines |
| `facet_overview` | `{"area":"src"}` | Areas, documents, declared entry points and links |

The optional `limit` is 1 through 20. For the overview it applies to each list. Use `.` for files at the root. The server can shorten a list to keep the encoded response within 60,000 bytes. If `truncated` is true, use a narrower query or path.

Dependency analysis uses relative paths and root `tsconfig.json` aliases. It records ambiguous imports as unresolved. It does not follow dynamic imports, `require` calls or workspace package mappings.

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

The embedding endpoint must accept `{model, input}` and return `data` with one `{index, embedding}` per input. The reranker must accept `{model, query, documents, top_n}` and return `results` with one `{index, relevance_score}` per document. Both use zero-based indexes. See the [tested provider contract](src/provider/provider.test.ts).

## Diagnose a result

| Symptom | Action |
| --- | --- |
| `missing`, `stale` or `incompatible` | Check the paths and model settings. Run `refresh` in the same environment. |
| `BUSY` | Wait for the active refresh to finish. A stopped process releases the lock. |
| `full-text` when embeddings are configured | Read `warnings`. Check the credential, model and dimensions. |
| `hybrid` when reranking is configured | The fused ranking is available. Check for a reranker warning or withheld input. |
| A refresh failed | Fix the reported cause and retry. The last complete generation remains intact. For damaged storage, use a fresh private data directory. |

## Verify changes

```sh
pnpm check
pnpm audit
pnpm build
pnpm smoke
pnpm benchmark
```

The benchmark creates 10,000 synthetic passages and uses a simulated embedding service. See the [measurements and method](docs/plan/search-performance.md#measurements) and the [architecture and design review](docs/architecture.md).

[Apache License 2.0](LICENSE)
