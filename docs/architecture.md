# Facet architecture

Facet indexes TypeScript, JavaScript and Markdown in one local project. A Git checkout supplies committed files. A plain folder supplies saved files. A coding agent can search that index and inspect direct dependencies. The agent receives source evidence and composes the answer. See the [setup guide](../README.md) for commands and client settings.

## 1. Introduction and goals

| Stakeholder | Goal |
| --- | --- |
| Developer | Find a behavior and verify the result against the cited commit or filesystem snapshot. |
| MCP client | Search, find definitions, inspect direct dependencies and identify repository areas. |
| Maintainer | Install the service, refresh a project and diagnose missing or stale evidence. |

### Design review

The original scaffold opened an FTS5 table and returned a fixed status. Its design required a hosted provider for search. The following changes address the gaps in that design.

| Finding | Implemented change | Benefit |
| --- | --- | --- |
| A hosted outage could prevent the first index from being built. | Use full-text search by default. Enable each hosted operation explicitly. | Local indexing and lookup require no credential or network connection. |
| A refresh and an MCP request can run at the same time. | Hold a separate writer lock during the build. Replace all records in a single SQLite transaction. | A reader sees a complete generation. A failed build leaves the previous generation intact. |
| A commit usually updates a branch file while `HEAD` stays unchanged. | Check the active branch reference, detached commit or packed reference data. | The server detects the next commit without a restart. |
| Copying every vector and sorting all scores on each query increased latency. | Load a bounded matrix per generation. Retain the best scores during the exact scan. | The selective query took 9.72 ms at p95 after warm-up with 10,000 passages. |
| A large response can exceed a client's message limit. | Measure the encoded response and remove complete records from the end when necessary. | The client receives valid evidence and a truncation flag. |

## 2. Constraints

- Run Node.js and SQLite on the developer workstation. Git mode also requires Git. Use MCP over standard input and output.
- Read one project snapshot per refresh. Do not change the project, load its plugins or fetch missing Git objects.
- Store each project index in its own directory. Keep the data directory outside the project.
- Use exact vector search. A remote service is necessary only for configured model operations.
- Follow the [technology stack decision](adr/0001-technology-stack.md). The parser is a runtime dependency of the indexer.

## 3. Context and scope

The developer selects a local directory and runs the CLI. Each server process serves one project. The client has no tool to change the project, source mode, provider, exclusions or index.

```mermaid
flowchart TB
    developer["Developer"]
    client["MCP client"]
    service["Facet"]
    git["Local Git checkout"]
    folder["Plain project folder"]
    embedding["Optional embedding endpoint"]
    rerank["Optional reranking endpoint"]
    developer -->|"Asks a question"| client
    developer -->|"Configures and refreshes"| service
    client -->|"Requests evidence over stdio"| service
    service -->|"Reads committed objects"| git
    service -->|"Reads saved files"| folder
    service -->|"Sends eligible text or queries"| embedding
    service -->|"Sends query and candidates"| rerank
```

The supported source extensions are `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.md` and `.markdown`. The root `package.json` and `tsconfig.json` supply metadata. The index does not include the text of those two files.

## 4. Solution strategy

1. Select the source from the project path. Apply the file rules before reading Git blobs or saved files.
2. Use the TypeScript compiler API to find declarations and static module references. Use Markdown headings to find sections.
3. Build the passages, symbol records and dependency edges. If configured, reuse compatible vectors and request missing vectors in batches.
4. Publish all indexes together. Only a current, compatible generation can supply evidence.
5. Run local lookups directly. For hybrid search, combine the lexical and semantic ranks. A separate provider can rerank a short list.

## 5. Building block view

The C4 container view shows the two local processes and the data they share.

```mermaid
flowchart TB
    git["Git object database"]
    folder["Filesystem"]
    client["Coding agent"]
    subgraph local["Facet on the workstation"]
      cli["Indexing CLI"]
      store[("SQLite, FTS5 and optional vectors")]
      server["Read-only MCP server"]
    end
    git -->|"Committed blobs"| cli
    folder -->|"Saved files"| cli
    folder -->|"File metadata and digests"| server
    cli -->|"Atomic publication"| store
    client -->|"Tool call"| server
    server -->|"Read snapshot"| store
    server -->|"Cited evidence"| client
```

| Module | Responsibility |
| --- | --- |
| [CLI](../src/cli) | Parse arguments, validate environment settings and select a local project. |
| [Indexer](../src/indexer) | Read Git objects or eligible files, parse source, resolve links, prepare embeddings and verify the revision before publication. |
| [Store](../src/store) | Control writer access, open read connections and replace one generation in SQLite. |
| [Engine](../src/engine) | Check freshness, retrieve evidence, rank candidates and prepare citations. |
| [Provider](../src/provider) | Validate independent HTTPS operations, credentials, deadlines, response sizes and model output. |
| [Server](../src/server) | Register the MCP tools, enforce request schemas and return structured results and errors. |

### Index data

| Record | Contents |
| --- | --- |
| Generation | Unique ID, source mode, commit or snapshot digest, publication time, configuration fingerprint, coverage and optional embedding identity, model, dimensions and count. The database stores the schema version in `user_version`. |
| File | Repository-relative path, area, entry point flag and document flag. |
| Passage | ID, file, inclusive line range, exact passage text and optional name or heading. FTS5 uses the passage table as its content source. |
| Vector | Passage ID, SHA-256 digest of the input text and normalized Float32 values. |
| Symbol | Name, declaration kind, path, range and export flag. Duplicate names retain separate records. |
| Dependency | Importing file and line, import or re-export, specifier, resolution status and optional indexed target. |

### Source boundaries and module resolution

The indexer separates named top-level declarations and Markdown headings. A passage has at most 3,200 UTF-16 code units. Longer sections can repeat up to two preceding lines within a 256-unit overlap budget. A very long single line uses several parts with the same line number. The indexer preserves surrogate pairs.

The indexer checks relative paths, supported extensions, directory index files and TypeScript sources for JavaScript import suffixes. It reads `baseUrl` and `paths` from the root configuration. It does not follow `extends` or run compiler plugins. Ambiguous targets stay unresolved. Paths outside the root have an explicit status. Node built-ins and packages declared in the root manifest are external. Other missing imports stay unresolved. Dynamic imports, CommonJS calls and workspace package mapping are outside this analysis.

An area is the first directory in a path. Root files use `.`. An overview includes document citations, entry points named in `main`, `bin` or `exports` that match indexed files, and resolved imports between areas.

## 6. Runtime view

### Refresh

1. Resolve the real project path. Use its SHA-256 digest in the private data directory name. A linked worktree has its own index.
2. Acquire the SQLite writer lock in an auxiliary lock file. The operating system releases the lock when the process exits.
3. Select the source. Git mode reads the commit at `HEAD`. Filesystem mode reads eligible files and computes a snapshot digest. If the source mode, revision and settings match the published generation, `refresh` skips parsing and embedding. The `rebuild` command forces both operations.
4. Git mode uses `git ls-tree` and `git cat-file --batch`. Each batch contains at most 1,024 blobs and 8 MiB. Filesystem mode uses the files from step 3. Both paths collect coverage and skip counts.
5. Parse and resolve against the selected paths. Group identical passage text. Reuse a vector only for the same endpoint, model, dimensions and input format. Send up to 16 passages and 24,000 UTF-16 code units per batch.
6. Replace the tables, FTS entries and generation record in a transaction. Check the commit or folder revision again before commit. Roll back if it changed or any write failed.

A failed initial build has no published index. If an older index exists, its revision and coverage remain available through status. A stale index cannot supply evidence.

### Automatic source selection

The CLI and MCP server check for Git metadata at the real project root. A `.git` directory or file selects Git mode. Git validates the working tree. A broken checkout, a missing commit or a subdirectory of a checkout causes an error. A plain folder needs no Git executable. The server checks the source again on each request. A mode change makes the previous generation incompatible. Old Git records without `sourceMode` retain their commit and settings.

In filesystem mode, the indexer visits directory entries in name order. It skips links, nested Git repositories and excluded directories. It checks the open file against its metadata and limits reads to 1 MiB. It hashes each eligible file, including root project metadata. The snapshot ID is a SHA-256 digest of each relative path, a zero byte and the fixed-size file digest in traversal order. A content hash identifies a snapshot but cannot restore it.

The reader caches file digests and checks file and directory metadata on each request. It compares device, inode, size and nanosecond modification and change times. If metadata changes, it enumerates the tree again and hashes changed files. The CLI remains the only writer. Use `refresh` after saving files.

### Retrieve evidence

1. Validate the request and check the current source revision. For file-based Git references, check `HEAD` and the loose branch ref. For packed branches, invalidate the cached commit when the branch or packed file changes. Other reference formats use Git.
2. For a configured semantic search, check freshness before sending the query. Embed the query outside the read transaction. Check freshness again when reading evidence.
3. Read a single SQLite snapshot. Verify the generation and configuration. Use direct lookups for symbols, dependencies and the overview.
4. For search, quote up to 24 distinct word tokens for FTS5. Weight paths, names and text by 2, 6 and 1. Use BM25 for lexical ranks. Apply the same file or directory filter to both candidate lists.
5. For available query vectors, scan normalized document vectors and keep the highest dot products. Merge both ranked lists. Each list adds `1 / (60 + rank)` to the passage score. Rank starts at 1.
6. Copy the cited passages and close the read transaction. The optional reranker receives at most 20 passages. Its response cannot change the generation, citations or text.
7. Return the results, coverage, source revision, generation, retrieval mode, warnings and timings. If an embedding request fails, use full-text search. If reranking fails, keep the fused order. A search with no matches can return an empty list.

### MCP contract

| Tool | Input | Output |
| --- | --- | --- |
| `facet_search` | Query of 1 to 1,024 characters, optional path and limit | Cited passages. Default limit 5. |
| `facet_find_symbol` | Exact name, optional path and limit | Definitions. Default limit 10. |
| `facet_dependencies` | File, optional direction and limit | Incoming or outgoing edges. The default is outgoing with limit 20. |
| `facet_overview` | Optional area and limit | Areas, documents, entry points and links. Default limit 20 per list. |
| `facet_index_status` | No arguments | Source mode, current and indexed revisions, freshness, coverage and publication details. |

Each result identifies `sourceMode`. Git results include `commit`. Filesystem results include `snapshot` and set `commit` to `null`. The `mode` field describes retrieval.

The limit is an integer from 1 through 20. The server rejects absolute paths and traversal. Responses contain structured content and equivalent JSON text. A 60,000-byte budget covers both. If a result does not fit, the server shortens the lists and sets `truncated`. If a single result cannot fit, the server reports an error.

## 7. Deployment view

Install the locked packages and build both entry points. Keep the generated modules together. The CLI loads the compiler when a refresh or rebuild needs it. The standalone server loads the MCP transport and retrieval code. The native SQLite module stays external to the JavaScript bundles.

Use a private local directory for the database. Facet creates its project directory with mode `0700` and sets the database to `0600` on POSIX systems. Only the CLI writes the index. SQLite write-ahead logging permits concurrent readers. Use the [configuration examples](../README.md#connect-an-mcp-client) to start the server.

## 8. Crosscutting concepts

### Data protection

- Accept only regular files or Git blobs up to 1 MiB. Skip symlinks, submodules, binary or invalid UTF-8 data, known build and vendor paths, generated file patterns and developer exclusions.
- Treat source, metadata, provider responses and tool inputs as data. Use Git arguments without a shell. Report errors without request bodies or credentials.
- Hosted operations require explicit local settings. Each operation uses one HTTPS endpoint with redirects disabled. The embedding service receives eligible source text and queries. The reranker receives the query and selected text. Paths and revision IDs are not separate request fields.
- The default content scan withholds matching text from hosted operations. It cannot identify every secret. Use path exclusions for sensitive files. A local result can still contain sensitive text. The MCP client's own data policy applies.

### Failure handling and timing

A document batch has a 15-second deadline. Query embedding and reranking share a 4-second network deadline. A transient request can have one retry. A response body cannot exceed 8 MiB. Reject missing indexes in provider output, invalid dimensions, nonfinite values, zero vectors and model mismatches. Only a validated result can enter the database.

The CLI reports refresh duration. The server reports tool duration. Search includes provider time and a warning category for degraded results. Use a new data directory to recover from unreadable storage. Rebuild from the selected source. Stop the server before removing local database files.

## 9. Architectural decisions

| Decision | Reason and trade-off |
| --- | --- |
| One Node.js package and two entry points | The CLI and server share types and SQLite. A service for multiple users would need separate access controls. |
| Automatic source selection | Git citations identify a commit. Filesystem citations identify saved content. Both require a refresh after the source changes. |
| Local full-text search by default | Teams can use the index offline. Semantic search requires a compatible, approved provider. |
| One matrix per generation | Each server keeps up to 128 MiB of vector values and at most 100,000 vector rows in the matrix. Larger indexes use a streaming scan. Both paths compute exact scores. |
| Client-directed retrieval | The client selects tools and composes answers. Facet does not run an additional generation model. |

## 10. Quality requirements

| Quality | Verification |
| --- | --- |
| Traceability | Compare paths, excerpts and line numbers with Git and filesystem fixtures, including final newlines and long sections. |
| Dependency accuracy | Check local links, aliases, re-exports, external packages, ambiguous targets and incoming edges. |
| Freshness | Check dirty files, new commits, detached HEAD, packed references, linked worktrees, saved edits, additions, deletions, mode changes and changed settings. |
| Recovery | Interrupt publication. Verify rollback, concurrent readers and writer exclusion. Refresh while a query is being reranked. |
| Data protection | Record simulated requests and check exclusions, reuse, content screening and output validation. |
| Availability | Simulate provider rejection, timeout and invalid data. Verify local results and explicit warnings. |
| Scale | Measure 10,000 passages with 384 dimensions. Target a warm local p95 below 40 ms and peak process memory below 320 MiB for the [benchmark workload](plan/search-performance.md#measurements). |
| Interoperability | Use the SDK, both stdio entry points, Codex and Claude Code to check discovery, search and invalid paths. |

## 11. Risks and technical debt

- Exact search still visits each vector. Measure the intended data set before selecting a larger deployment. Consider a specialized vector index if repeated measurements exceed the target. Compare recall against the exact scan.
- The refresh process holds the selected text and extracted records in memory. A changed revision triggers a new parse. Embedding reuse limits network work. For large repositories, measure refresh time before adding a blob-level parse cache.
- Static imports cannot describe all runtime relationships. The overview reports only direct resolved links.
- Live provider latency, rate limits and retention depend on the configured service. The included benchmark uses a simulated provider.
- Warm filesystem checks still read metadata for each selected file and directory. Large folders and high-latency filesystems increase this cost. Use a local filesystem that reports file and directory changes reliably.

## 12. Glossary

| Term | Meaning |
| --- | --- |
| BM25 | A full-text relevance score based on term frequency and document length. |
| Embedding | A vector that represents text for similarity search. |
| FTS5 | The SQLite full-text search module. |
| Generation | One published set of records for a revision and indexing configuration. |
| MCP | Model Context Protocol. The interface between Facet and its clients. |
| Passage | A cited span of indexed code or documentation. |
| Reciprocal rank fusion | A procedure that combines ranked lists using the position of each item. |
| Symbol | A named declaration in source code. |
