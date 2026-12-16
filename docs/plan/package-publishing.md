# Package publishing implementation plan

## Goal and scope

A maintainer can publish the [Facet MCP server](../architecture.md) to GitHub Packages from a stable GitHub release. A user can install the package and run `facet`. Keep the source build available. Do not give the build job permission to publish.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Prepare a package | The build includes the CLI, the server and their shared modules. | [Task 1](#phase-1--prepare-the-work) |
| Check the package | A clean installation indexes a checkout and answers an MCP request. | [Task 2](#phase-1--prepare-the-work) |
| Publish a release | A release such as `v0.1.0` selects the package version. Only the publish job can upload the tested file to the registry. | [Task 3](#phase-2--deliver-the-change) |

## Implementation phases

### Phase 1 — Prepare the work

**Done when** The installed CLI works outside the source directory.

- [x] **Task 1** Set the package name, registry, files and server version.
  - **Depends on** None.
  - **Verify** Build the package. Inspect the file list and metadata.
- [x] **Task 2** Run the MCP smoke test with the installed executable.
  - **Depends on** Task 1.
  - **Verify** Check the version, tool list, search result and invalid path response.

### Phase 2 — Deliver the change

**Done when** The release workflow uses the same package that passed the checks.

- [x] **Task 3** Connect the checks to a stable release. Document installation and release steps.
  - **Depends on** Task 2.
  - **Verify** Check workflow syntax, release filters and permissions. Test the publish command in dry-run mode.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | The installed package runs the CLI and the MCP server. | Tasks 1 and 2 | Pass |
| AC-002 | Only a stable release with a valid version can publish the tested package. | Task 3 | Pass |

## Definition of done

All task checks and acceptance checks pass. The documentation explains how to install and publish the package.
