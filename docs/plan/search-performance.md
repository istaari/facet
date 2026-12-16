# Search performance implementation plan

## Goal and scope

Maintainers can measure local search latency separately from network time. See the [architecture](../architecture.md) for the first release.

## How it works

| Step | What happens | Build with |
| --- | --- | --- |
| Input | Build a reproducible benchmark with 10,000 passages. Measure cold and warm operations. | [Task 1](#phase-1--prepare-the-input) |
| Result | Use the measurements to reduce repeated work. Document limits and how to run Facet. | [Task 2](#phase-2--deliver-the-result) |

## Implementation phases

### Phase 1 — Prepare the input

**Done when** the input check passes.

- [x] **Task 1** Build a reproducible benchmark with 10,000 passages. Measure cold and warm operations.
  - **Depends on** None.
  - **Verify** Record median and p95 times, dimensions and peak memory. Check which result is first.

### Phase 2 — Deliver the result

**Done when** the result check passes.

- [x] **Task 2** Use the measurements to reduce repeated work. Document limits and how to run Facet.
  - **Depends on** Task 1.
  - **Verify** Repeat the benchmark and check results across refreshes. Exercise the built server over stdio.

## Acceptance checks

| ID | Acceptance criterion | Verified by | Status |
| --- | --- | --- | --- |
| AC-001 | Record median and p95 times, dimensions and peak memory. Check which result is first. | Task 1 | Pass |
| AC-002 | Repeat the benchmark and check results across refreshes. Exercise the built server over stdio. | Task 2 | Pass |

## Definition of done

Both checks pass. Run `pnpm check` and `pnpm build`. Update the documentation.

## Measurements

Run `pnpm benchmark` from a Git checkout after installation. This test uses a temporary database, 10,000 synthetic passages, unit vectors with 384 dimensions and a simulated provider. It checks the first hit on every request. It excludes six initial calls per query from the distribution. Each group has 80 sequential samples. The local time includes the freshness check and database read. It excludes the provider and the MCP transport.

These results are from one Linux x64 workspace with Node 24.24.0. The comparison uses the same queries and data before and after the changes. The baseline is [ccf5f88](https://github.com/istaari/facet/commit/ccf5f885d84cd4ed91a39f67fdabd8717ed7044d). Times are in milliseconds.

| Operation | Median before | Median after | p95 before | p95 after |
| --- | ---: | ---: | ---: | ---: |
| Exact symbol | 6.73 | 0.27 | 12.05 | 0.47 |
| Full-text search | 5.47 | 0.39 | 13.88 | 0.56 |
| Hybrid, one matching term | 80.56 | 7.31 | 182.54 | 9.72 |
| Hybrid, one common and one rare term | 83.86 | 14.78 | 179.42 | 25.11 |

The first hybrid query took 61.71 ms after the change. It loaded the vectors. The simulated provider took 0.30 ms at the median and 0.45 ms at p95 for the selective query. These numbers exclude real network and model latency. Peak resident memory for the full benchmark process, including construction of the data, decreased from 231 MiB to 179 MiB.

For this workload, use a warm local p95 target of 40 ms and a peak memory target of 320 MiB. Measure again on the target workstation. A higher dimension count, a larger index or simultaneous requests can increase both costs.
