# Facet

[![Node.js 22 or later](docs/assets/node.svg)](package.json)
[![MCP over stdio](docs/assets/mcp.svg)](#connect-an-mcp-client)
[![Apache License 2.0](docs/assets/license.svg)](LICENSE)

**Facet lets your coding agent search a local project, find definitions and trace imports.** It runs locally as a Model Context Protocol (MCP) server for TypeScript, JavaScript, JSX, TSX and Markdown.

A text search for `openIndexStore` turns up tests and documentation alongside the definition. Ask Facet for the definition and you get the file, line range and source revision. Follow the imports to see which files depend on that module.

![Facet indexes the Git commit or saved files in a local SQLite database. A coding agent sends MCP requests and receives cited results.](docs/assets/how-it-works.svg)

[Quick start](#quick-start) · [Walkthrough](#walkthrough) · [Tools](#tools) · [Contributing](#contributing)

## Quick start

Set `FACET_REPOSITORY_PATH` to a **local directory**. Facet detects the source automatically. Local search needs no API key.

| Project | Facet reads | Run `refresh` after |
| --- | --- | --- |
| Git checkout | The commit at `HEAD` | A commit, pull or branch switch |
| Folder without Git | Files saved on disk | Saving, adding, renaming or deleting files |

**Keep the index private.** `FACET_DATA_DIRECTORY` contains source text. Choose a directory outside the project. [Exclude sensitive paths](docs/configuration.md#control-what-leaves-the-project) before the first refresh.

Build from source with Node.js 24 and pnpm 9.15.9. This example uses Git to download Facet and index its own code. If you do not have Git, [download the source ZIP](https://github.com/istaari/facet/archive/refs/heads/main.zip), open the extracted folder in your terminal and start with `pnpm install`.

```sh
git clone https://github.com/istaari/facet.git
cd facet
pnpm install --frozen-lockfile
pnpm build

export FACET_REPOSITORY_PATH="$PWD"
export FACET_DATA_DIRECTORY="$HOME/.local/share/facet"

node dist/cli/index.js refresh
node dist/cli/index.js status
```

Look for `"state":"current"`. The `sourceMode` field shows `git` or `filesystem`. This screenshot uses `jq` to show the counts and state for one checkout.

![Terminal showing refresh indexing 47 files, 327 passages, 252 symbols and 191 dependencies, followed by a current status.](docs/assets/status.png)

### Search a folder without Git

Stay in the Facet installation directory. Point Facet at your existing project folder. You can skip `git init` and use the files as they are.

```sh
export FACET_REPOSITORY_PATH="$HOME/projects/my-app"
node dist/cli/index.js refresh
node dist/cli/index.js status
```

The [v0.1.0 package](docs/publishing.md#install-a-release) supports Git checkouts only. Use the source build above for filesystem mode.

## Connect an MCP client

Your client starts Facet over standard input and output. Replace the example paths with absolute paths. Use the same project and data directory as the CLI. The server script stays in the Facet installation, even when you index another project.

<details>
<summary>Codex · config.toml</summary>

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
<summary>Claude Code · .mcp.json</summary>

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

## Walkthrough

With Facet itself indexed, ask your coding agent the following question.

> Use Facet to find the definition of `openIndexStore`. Which files import its module? Show the commit, paths and line numbers.

### 1. Find the definition

The agent calls `facet_find_symbol` with `{"name":"openIndexStore"}`. In this local checkout, the result points to [src/store/sqlite.ts](src/store/sqlite.ts#L97-L116), lines 97–116. You can repeat the call in MCP Inspector.

![MCP Inspector showing the facet_find_symbol request for openIndexStore and its exported function definition in src/store/sqlite.ts.](docs/assets/symbol.png)

### 2. Follow the imports

The agent calls `facet_dependencies` with `{"path":"src/store/sqlite.ts","direction":"incoming"}`. The diagram shows one imported name from each of three matching files.

![Three files import the SQLite module. The reader imports openReader, the indexer imports publish, and the SQLite test imports openIndexStore.](docs/assets/imports.svg)

### 3. Check the source

[The reader](src/engine/reader.ts#L4) imports `openReader`. [The indexer](src/indexer/index.ts#L5) imports `publish`. [The test](src/store/sqlite.test.ts#L13-L16) imports and calls `openIndexStore`. An import tells you which module a file depends on. Check the cited source to confirm a function call.

Git mode ignores uncommitted edits. In a folder without Git, each result includes a snapshot hash of the indexed files. In either mode, Facet withholds stale results until you run `node dist/cli/index.js refresh` again. The running server picks up the new index.

## Tools

All five tools are read-only. The CLI updates the index.

| MCP tool | What it returns |
| --- | --- |
| `facet_index_status` | Source mode, current and indexed revisions, freshness and file counts |
| `facet_search` | Ranked passages from code and documentation |
| `facet_find_symbol` | Exact, case-sensitive definitions and line ranges |
| `facet_dependencies` | Direct imports and re-exports in either direction |
| `facet_overview` | Top-level areas, documents, entry points and links between areas |

Facet makes no model requests by default. Your MCP client receives the results. [Optional hosted search](docs/configuration.md#optional-hosted-search) sends source passages and queries to the providers you configure.

See [tool examples, limits and path rules](docs/configuration.md#tool-inputs-and-results) and [troubleshooting](docs/configuration.md#diagnose-a-result).

## Contributing

Found a missed definition or an unresolved import? [Open an issue](https://github.com/istaari/facet/issues) with a minimal example, the tool arguments and the expected path and line. Remove private code and credentials first.

For a code change, start with the [indexer](src/indexer), [search engine](src/engine) or [MCP tools](src/server/mcp.ts). Add a test beside the code you change. Run these checks before opening a pull request.

```sh
pnpm check
pnpm audit
pnpm build
pnpm smoke
```

[CI](https://github.com/istaari/facet/actions/workflows/check.yml) also tests the packaged CLI in a clean installation. For ranking or latency changes, run `pnpm benchmark` and compare the [benchmark results and method](docs/plan/search-performance.md#measurements).

[Architecture](docs/architecture.md) · [Engineering guidelines](AGENTS.md) · [Publishing](docs/publishing.md#publish-a-version) · [Apache 2.0](LICENSE)
