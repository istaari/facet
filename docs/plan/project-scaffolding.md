# Project scaffolding and tooling implementation plan

## Goal and scope

When this work is complete, a developer can clone Facet, install the dependencies with pnpm, and run the format, lint, type-check, test, and build commands. All commands pass. The repository holds the module skeleton, the SQLite and MCP foundations, and a continuous integration check.

This work does not implement indexing, search, retrieval, or provider calls. It prepares the project so that each later feature adds behavior inside a fixed structure.

- Use Node.js LTS as the runtime and pnpm as the package manager.
- Use TypeScript with strict compiler options and `NodeNext` module resolution.
- Use `better-sqlite3` with FTS5, Zod, `node:test`, the official MCP SDK, and `tsup`.
- Keep one package with internal modules. Do not add a workspace monorepo.
- Keep source access read-only. Write local data outside the checkout.
- Link: [architecture.md](../architecture.md). The stack decisions follow the finalized technology selection for Facet.

## How it works

A developer sets up the repository, verifies the quality gates, exercises the foundations, and builds the package. Continuous integration repeats the same checks on each pull request.

| Step | What happens | Build with |
| --- | --- | --- |
| Install and configure | The developer runs `pnpm install`. pnpm resolves the locked dependencies and the TypeScript configuration applies. | [Task 1](#phase-1--repository-and-package-setup), [Task 2](#phase-1--repository-and-package-setup) |
| Verify quality gates | The developer runs `pnpm check`. Format, lint, type-check, and tests pass. | [Task 3](#phase-2--formatting-linting-and-type-checking), [Task 4](#phase-2--formatting-linting-and-type-checking), [Task 5](#phase-3--test-runner-and-module-skeleton) |
| Exercise foundations | The developer opens the SQLite store, starts the MCP server, and runs the CLI help. | [Task 6](#phase-4--sqlite-mcp-and-cli-foundations), [Task 7](#phase-4--sqlite-mcp-and-cli-foundations), [Task 8](#phase-4--sqlite-mcp-and-cli-foundations) |
| Build and integrate | The developer runs `pnpm build`. Continuous integration runs the same checks on a pull request. | [Task 9](#phase-5--build-and-continuous-integration), [Task 10](#phase-5--build-and-continuous-integration), [Task 11](#phase-5--build-and-continuous-integration) |

## Implementation phases

Each task has a number and one result. Check off a task when its verification passes.

### Phase 1 — Repository and package setup

**Done when** `pnpm install` completes on a clean checkout and `pnpm typecheck` passes on the empty skeleton.

- [x] **Task 1** Create the package manifest and repository hygiene files. Add `package.json` with `type: module`, the Node engine range, `packageManager` set to the pinned pnpm version, the `bin` entry, and the `format`, `format:check`, `lint`, `typecheck`, `test`, `check`, and `build` scripts. Add `.gitignore`, `.npmrc`, and a Node version file.
  - **Depends on** None.
  - **Verify** Run `pnpm install`. The command completes and writes a lockfile. `node --version` matches the pinned range.
- [x] **Task 2** Add the TypeScript configuration. Create `tsconfig.base.json` with the strict compiler options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `noImplicitOverride`, `noImplicitReturns`). Create `tsconfig.json` with `module: NodeNext`, `moduleResolution: NodeNext`, and the `src` and `test` includes.
  - **Depends on** Task 1.
  - **Verify** Run `pnpm typecheck`. The command reports no errors.

### Phase 2 — Formatting, linting, and type checking

**Done when** `pnpm format:check` and `pnpm lint` pass with zero warnings.

- [x] **Task 3** Add Prettier. Create the Prettier configuration with `printWidth: 100` and the ignore file.
  - **Depends on** Task 1.
  - **Verify** Run `pnpm format:check`. The command reports no formatting differences.
- [x] **Task 4** Add the ESLint flat configuration. Reuse the reference rule set: `@eslint/js`, `typescript-eslint` type-checked rules with `projectService`, `@stylistic`, `eslint-plugin-import-x`, and `eslint-plugin-sonarjs`. Keep `import/no-cycle` and the import order, complexity, and naming rules. Do not add a workspace-boundaries rule.
  - **Depends on** Task 2, Task 3.
  - **Verify** Run `pnpm lint`. The command reports no errors and no warnings with `--max-warnings 0`.

### Phase 3 — Test runner and module skeleton

**Done when** `pnpm test` runs a passing smoke test and the module directories hold typed interfaces.

- [x] **Task 5** Add the test runner and the module skeleton. Add `tsx` to run TypeScript and set `test` to run `node:test`. Create the module directories `src/indexer`, `src/engine`, `src/store`, `src/provider`, and `src/server`. In each module, export one placeholder interface that states its responsibility from the building block view. Add one smoke test that imports a module and asserts a trivial result.
  - **Depends on** Task 2.
  - **Verify** Run `pnpm test`. The smoke test passes.

### Phase 4 — SQLite, MCP, and CLI foundations

**Done when** the store creates an FTS5 table, the MCP server lists a placeholder tool, and the CLI prints its help.

- [x] **Task 6** Add the SQLite foundation. Add `better-sqlite3`. In `src/store`, add a function that opens a database and creates one FTS5 virtual table. Fail with a clear error if the SQLite build does not include FTS5.
  - **Depends on** Task 5.
  - **Verify** Run `pnpm test` with a new test that opens an in-memory database and creates an FTS5 table. The test passes.
- [x] **Task 7** Add the MCP server foundation. Add `@modelcontextprotocol/sdk` and `zod`. In `src/server`, connect a stdio transport and register one placeholder index-status tool. Validate the tool input with a Zod schema. The tool returns a fixed, source-free status record.
  - **Depends on** Task 5.
  - **Verify** Run `pnpm test` with a test that uses an in-memory MCP client transport to list the tools and call the status tool. The client receives the registered tool and a valid result.
- [x] **Task 8** Add the CLI foundation. In `src/server` or a `src/cli` entry, parse arguments with `node:util` `parseArgs`. Support `--help` and a `status` subcommand placeholder. Load configuration with a Zod schema and report a clear error for invalid configuration.
  - **Depends on** Task 5.
  - **Verify** Run the CLI with `--help`. The command prints the usage text and exits with code 0.

### Phase 5 — Build and continuous integration

**Done when** `pnpm build` produces a runnable distribution and continuous integration runs the checks on a pull request.

- [x] **Task 9** Add the build. Configure `tsup` to bundle the CLI and MCP server entry points to `dist`. Add the Node shebang and set the `bin` target to the built file.
  - **Depends on** Task 7, Task 8.
  - **Verify** Run `pnpm build`, then run the built CLI with `--help`. The command prints the usage text and exits with code 0.
- [x] **Task 10** Add the continuous integration workflow. Create a GitHub Actions workflow that pins each action to a commit SHA, installs with a frozen lockfile, runs `pnpm check`, runs the dependency audit, runs `pnpm build`, and smoke-tests the built CLI.
  - **Depends on** Task 9.
  - **Verify** Run `pnpm check` and `pnpm build` locally with the same commands the workflow uses. Both succeed. The workflow file passes the Actions schema.
- [x] **Task 11** Record the stack decision. Create `docs/adr/0001-technology-stack.md`. State the selected runtime, package manager, SQLite driver, validation library, test runner, build tool, and the single-package layout, with the rationale and the rejected alternatives.
  - **Depends on** None.
  - **Verify** Confirm the architecture document and the ADR agree on the runtime and storage choices. The internal links resolve.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | `pnpm install --frozen-lockfile` succeeds on a clean checkout. | Task 1, Task 10 | Pass |
| AC-002 | `pnpm check` passes format, lint with zero warnings, type-check, and tests. | Task 3, Task 4, Task 5 | Pass |
| AC-003 | The store creates an FTS5 virtual table without error. | Task 6 test | Pass |
| AC-004 | The MCP server starts over stdio and lists the placeholder status tool. | Task 7 test | Pass |
| AC-005 | The CLI prints usage and exits with code 0 for `--help`. | Task 8 | Pass |
| AC-006 | `pnpm build` produces a distribution and the built CLI prints its help. | Task 9, Task 10 smoke test | Pass |
| AC-007 | Continuous integration runs check, audit, and build on each pull request. | Task 10 | Pass |

## Definition of done

All task checks and acceptance checks pass. The architecture document and the stack ADR agree. Update affected documentation.
