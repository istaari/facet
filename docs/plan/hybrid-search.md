# Hybrid search implementation plan

## Goal and scope

A developer can enable hosted search for approved repositories. Local search stays available if a query request fails. See the [architecture](../architecture.md) for the first release.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Input | Validate separate model settings and responses. Batch and reuse document vectors. Reject failed builds. | [Task 1](#phase-1--prepare-the-input) |
| Result | Combine cosine and text ranks. Rerank a short list after the database read ends. | [Task 2](#phase-2--deliver-the-result) |

## Implementation phases

### Phase 1 — Prepare the input

**Done when** the input check passes.

- [x] **Task 1** Validate separate model settings and responses. Batch and reuse document vectors. Reject failed builds.
  - **Depends on** None.
  - **Verify** Use a fake provider. Check payloads, deadlines, retries, exclusions, output validation and reuse across commits.

### Phase 2 — Deliver the result

**Done when** the result check passes.

- [x] **Task 2** Combine cosine and text ranks. Rerank a short list after the database read ends.
  - **Depends on** Task 1.
  - **Verify** Test exact matches, search modes, unavailable services and generation consistency across asynchronous calls.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | Use a fake provider. Check payloads, deadlines, retries, exclusions, output validation and reuse across commits. | Task 1 | Pass |
| AC-002 | Test exact matches, search modes, unavailable services and generation consistency across asynchronous calls. | Task 2 | Pass |

## Definition of done

Both checks pass. Run `pnpm check` and `pnpm build`. Update the documentation.
