# Facet

[![Node.js 22 or later](docs/assets/node.svg)](package.json)
[![MCP over stdio](docs/assets/mcp.svg)](#connect-an-mcp-client)
[![Apache License 2.0](docs/assets/license.svg)](LICENSE)

**Facet lets your coding agent search a Git checkout, find definitions and trace imports.** It runs locally as a Model Context Protocol (MCP) server for TypeScript, JavaScript, JSX, TSX and Markdown.

A text search for `openIndexStore` turns up tests and documentation alongside the definition. Ask Facet for the definition and you get the file, line range and Git commit. Follow the imports to see which files depend on that module.

![Facet reads the files at HEAD into a local SQLite index. A coding agent sends MCP requests and receives cited results.](docs/assets/how-it-works.svg)

[Quick start](#quick-start) · [Walkthrough](#walkthrough) · [Tools](#tools) · [Contributing](#contributing)

## Quick start

Use Git, Node.js 24 and pnpm 9.15.9. This example indexes Facet itself. Local search needs no API key.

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

Look for `"state":"current"`. The screenshot uses `jq` to show just the counts and state. Your counts depend on the commit.

![Terminal showing refresh indexing 47 files, 327 passages, 252 symbols and 191 dependencies, followed by a current status.](docs/assets/status.png)

- **To search another project**, point `FACET_REPOSITORY_PATH` at its local Git root, for example `"$HOME/projects/my-app"`. Clone a GitHub URL first. Run `refresh` again.
- **Keep the index private.** `FACET_DATA_DIRECTORY` stores source text. Choose a directory outside the checkout. [Exclude sensitive paths](docs/configuration.md#control-what-leaves-the-checkout) before the first refresh.

After the first release, you can also [install the `facet` command from GitHub Packages](docs/publishing.md#install-a-release).

## Connect an MCP client

Your client starts Facet over standard input and output. Replace the example paths with absolute paths. Use the same checkout and data directory as the CLI. The server script stays in the Facet installation, even when you index another project.

<details>
<summary>Codex · config.toml</summary>

```toml
[mcp_servers.facet]
command = "node"
args = ["/absolute/path/to/facet/dist/server/stdio.js"]

[mcp_servers.facet.env]
FACET_REPOSITORY_PATH = "/absolute/path/to/facet"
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
        "FACET_REPOSITORY_PATH": "/absolute/path/to/facet",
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

Facet reads **committed files at `HEAD`**. Uncommitted edits stay out of the index. If `HEAD` changes, Facet withholds stale results until you run `node dist/cli/index.js refresh` again.

## Tools

All five tools are read-only. The CLI updates the index.

| MCP tool | What it returns |
| --- | --- |
| `facet_index_status` | Current and indexed commits, freshness and file counts |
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
