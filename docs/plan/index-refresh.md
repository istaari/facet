# Index refresh implementation plan

## Goal and scope

The CLI can publish an index outside the checkout. A failed refresh keeps the previous generation available. See the [architecture](../architecture.md) for the first release.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Input | Add the SQLite schema, checkout identity, writer lock and atomic replacement. | [Task 1](#phase-1--prepare-the-input) |
| Result | Connect refresh and status to the CLI. Check the commit before publication. Skip work on an unchanged generation. | [Task 2](#phase-2--deliver-the-result) |

## Implementation phases

### Phase 1 — Prepare the input

**Done when** the input check passes.

- [x] **Task 1** Add the SQLite schema, checkout identity, writer lock and atomic replacement.
  - **Depends on** None.
  - **Verify** Test rollback, two writers and access from a reader during publication.

### Phase 2 — Deliver the result

**Done when** the result check passes.

- [x] **Task 2** Connect refresh and status to the CLI. Check the commit before publication. Skip work on an unchanged generation.
  - **Depends on** Task 1.
  - **Verify** Test missing, current and stale status, a changed configuration and a failed refresh. Run the built CLI on a checkout.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | Test rollback, two writers and access from a reader during publication. | Task 1 | Pass |
| AC-002 | Test missing, current and stale status, a changed configuration and a failed refresh. Run the built CLI on a checkout. | Task 2 | Pass |

## Definition of done

Both checks pass. Run `pnpm check` and `pnpm build`. Update the documentation.
