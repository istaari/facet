# Local retrieval implementation plan

## Goal and scope

A coding agent can find evidence in a current index without network access. See the [architecture](../architecture.md) for the first release.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Input | Rank literal terms with FTS5. Look up definitions, dependencies and areas in one read transaction. | [Task 1](#phase-1--prepare-the-input) |
| Result | Expose the five read operations over MCP. Validate arguments, bound results and report stale indexes. | [Task 2](#phase-2--deliver-the-result) |

## Implementation phases

### Phase 1 — Prepare the input

**Done when** the input check passes.

- [x] **Task 1** Rank literal terms with FTS5. Look up definitions, dependencies and areas in one read transaction.
  - **Depends on** None.
  - **Verify** Check ranking, line citations, path filters, graph direction and entry points on committed fixtures.

### Phase 2 — Deliver the result

**Done when** the result check passes.

- [x] **Task 2** Expose the five read operations over MCP. Validate arguments, bound results and report stale indexes.
  - **Depends on** Task 1.
  - **Verify** Run an SDK client against the server. Check discovery, tool calls, invalid arguments and refresh recovery.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | Check ranking, line citations, path filters, graph direction and entry points on committed fixtures. | Task 1 | Pass |
| AC-002 | Run an SDK client against the server. Check discovery, tool calls, invalid arguments and refresh recovery. | Task 2 | Pass |

## Definition of done

Both checks pass. Run `pnpm check` and `pnpm build`. Update the documentation.
