# Git snapshot implementation plan

## Goal and scope

A refresh reads only eligible files from one commit. It gives each passage a path and a line range. See the [architecture](../architecture.md) for the first release.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Input | Read the tree at HEAD. Apply exclusions before reading blobs in batches. | [Task 1](#phase-1--prepare-the-input) |
| Result | Extract code declarations, document sections, static imports and entry points. Resolve paths against the snapshot. | [Task 2](#phase-2--deliver-the-result) |

## Implementation phases

### Phase 1 — Prepare the input

**Done when** the input check passes.

- [x] **Task 1** Read the tree at HEAD. Apply exclusions before reading blobs in batches.
  - **Depends on** None.
  - **Verify** Use a Git fixture with a dirty file, binary data, a link and an excluded path. Only committed, eligible text is available.

### Phase 2 — Deliver the result

**Done when** the result check passes.

- [x] **Task 2** Extract code declarations, document sections, static imports and entry points. Resolve paths against the snapshot.
  - **Depends on** Task 1.
  - **Verify** Test duplicate names, long lines, aliases, ambiguous paths, external packages and re-exports.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | Use a Git fixture with a dirty file, binary data, a link and an excluded path. Only committed, eligible text is available. | Task 1 | Pass |
| AC-002 | Test duplicate names, long lines, aliases, ambiguous paths, external packages and re-exports. | Task 2 | Pass |

## Definition of done

Both checks pass. Run `pnpm check` and `pnpm build`. Update the documentation.
