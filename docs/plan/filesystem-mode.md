# Filesystem mode implementation plan

## Goal and scope

Use Facet with a local folder that has no Git repository. Keep the [Git snapshot rules](git-snapshot.md) and the [read-only MCP interface](../architecture.md). The CLI and server must select the same source without a new setting.

- Use committed files in a Git working tree. Report invalid Git metadata and missing commits.
- In a plain folder, read eligible saved files. Apply the same exclusions and size limits. Keep links and nested repositories outside the scan.
- Identify filesystem results with a content digest. Reject stale results and roll back a refresh if the source changes during the build.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Select a folder | A developer sets `FACET_REPOSITORY_PATH` to a plain folder. Facet can read it without Git. | [Task 1](#phase-1--prepare-the-input) |
| Run `refresh` | Facet indexes the saved files and verifies the snapshot before publication. | [Task 2](#phase-2--deliver-the-change) |
| Use an MCP tool | The client sees the source mode. A changed file requires a new refresh. | [Task 3](#phase-2--deliver-the-change) |

## Implementation phases

### Phase 1 — Prepare the input

**Done when** Both sources apply the file rules and keep their boundaries.

- [x] **Task 1** Detect the source and read a deterministic filesystem snapshot.
  - **Depends on** None.
  - **Verify** Test plain folders, nested repositories, worktrees, exclusions, links, generated files and content changes. Retain the Git snapshot tests.

### Phase 2 — Deliver the change

**Done when** The CLI and MCP server agree on the current snapshot.

- [ ] **Task 2** Publish and check the selected revision. Keep existing Git indexes readable.
  - **Depends on** Task 1.
  - **Verify** Test refresh, rebuild, unchanged and stale states, mode changes and rollback. Check earlier Git records.
- [ ] **Task 3** Return source details through all five tools. Update the user and architecture guides.
  - **Depends on** Task 2.
  - **Verify** Run SDK and stdio tests with and without Git. Verify examples, links and diagrams.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | A plain folder works without Git and Git selection stays strict. | Task 1 | Pass |
| AC-002 | Only a complete and current snapshot supplies results. | Task 2 | Pending |
| AC-003 | The client sees the selected mode and can use all five tools. | Task 3 | Pending |

## Definition of done

All checks pass. Run `pnpm check`, `pnpm audit`, `pnpm build` and `pnpm smoke`. Test the packaged CLI.
