# 1. Technology stack and tooling

- Status: accepted
- Date: 2026-12-06

## Context

Facet is a repository evidence service and MCP server that runs on a developer
workstation. The architecture document fixes the main shape: TypeScript on
Node.js, one SQLite database per checkout with FTS5, MCP over stdio, and a
hosted provider for embeddings and reranking. This record states the concrete
runtime, package manager, libraries, and tooling and the rationale for each. The
istaari/hugo repository served as a reference for conventions. We did not copy
its choices without evaluation.

## Decision

- **Runtime and package manager:** Node.js LTS with pnpm.
- **SQLite and vector search:** `better-sqlite3` with FTS5. Store Float32
  embedding blobs and compute cosine similarity in TypeScript for the first
  release. Add the `sqlite-vec` extension later behind the same interface.
- **Validation:** Zod for MCP tool inputs, configuration, and provider
  responses.
- **Test runner:** the built-in `node:test` runner, with `tsx` to run
  TypeScript.
- **Build tool:** `tsup` (esbuild) to bundle the CLI and the MCP stdio server to
  `dist`. Keep `better-sqlite3` external because it is a native addon.
- **Repository layout:** one package with internal modules (`indexer`,
  `engine`, `store`, `provider`, `server`, `cli`). No workspace monorepo.
- **Linting and formatting:** ESLint 10 flat config with the type-checked
  `typescript-eslint` rules, `@stylistic`, `eslint-plugin-import-x` (including
  `import/no-cycle`), and `eslint-plugin-sonarjs`, plus Prettier with a print
  width of 100.

## Consequences

- The ecosystem is mature for SQLite, the MCP SDK, and distribution to varied
  workstations. The architecture document's Node.js constraint stays valid.
- A build step and a separate test runner are needed, because Node.js does not
  run TypeScript directly. `tsx` and `tsup` cover these needs.
- One validation model (Zod) covers every trust boundary and shares its inferred
  types with the MCP SDK.
- `import/no-cycle` guards against circular imports. A directory-boundary lint
  rule is deferred until the module layout is stable and a boundary is worth
  protecting.
- The single-package layout avoids premature structure. A workspace split is
  possible later if Facet must publish a reusable package.

## Alternatives considered

- **Bun** as an all-in-one runtime, installer, test runner, and bundler, with
  built-in `bun:sqlite`. Rejected for the first release because it would change
  the architecture's Node.js constraint, and because the Node.js ecosystem for
  native SQLite and the MCP SDK is more mature and easier to distribute.
- **`node:sqlite`**, the built-in driver. Rejected for now because it is still
  experimental and its FTS5 and extension support are less reliable.
- **ajv** with JSON Schema. Rejected because it would add a second validation
  model beside the Zod schemas that the MCP SDK already uses.
- **Vitest** as the test runner. Not selected because `node:test` meets the
  current need with no added dependency. Revisit if provider and Git mocking
  grow heavy.
