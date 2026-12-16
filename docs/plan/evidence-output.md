# Evidence output implementation plan

## Goal and scope

Each result must cite a real line of the committed file. A large response must keep complete records within the client message budget. See the [architecture](../architecture.md).

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Extract | A file has one line and a final newline. The index records line 1. | [Task 1](#phase-1--correct-the-range) |
| Respond | A client asks for large passages. The server returns the first complete records that fit. | [Task 2](#phase-2--bound-the-message) |

## Implementation phases

### Phase 1 — Correct the range

**Done when** the citation stops at the last line in the file.

- [x] **Task 1** Remove the extra line after a final newline. Change the index fingerprint to require a refresh.
  - **Depends on** None.
  - **Verify** Test LF, CRLF, empty files, blank lines and a file without a final newline.

### Phase 2 — Bound the message

**Done when** the client receives complete results, with a truncation flag if necessary.

- [x] **Task 2** Limit the encoded tool response. Keep both structured and text output.
  - **Depends on** Task 1.
  - **Verify** Request large results. Test both built entry points and check search and validation in Codex and Claude Code.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | A single line has the inclusive range 1 to 1. | Task 1 | Pass |
| AC-002 | Both clients receive valid evidence and detect path errors. | Task 2 | Pass |

## Definition of done

Both checks pass. Run the full project checks and update the documentation.
