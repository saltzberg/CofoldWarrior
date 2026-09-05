# Roadmap: prototype to deployable dashboard

## Intended state

A user can open a documented cofold experiment package without changing code.
The app discovers its metadata, creates useful filters from Parquet types, and
loads the exact structure linked to any selected model row.

PXR remains a public regression fixture. It does not define application logic.

## Current gap

| Capability | Current state | Intended state |
|---|---|---|
| Metadata source | Local directory or remote v1 manifest | Versioned experiment package |
| Required schema | Validated `model_id`, `system_id`, `method_id` | Preparation-time diagnostics |
| Custom columns | Lazy type-driven scalar filters | Rich DataWarrior-like controls |
| Structure lookup | Generic `model_id` structure-index join | All storage variants and caching |
| Structure preparation | PXR-only scripts | Validating, restartable preparation tool |
| Test data | One structural subset | PXR plus two non-PXR conformance fixtures |
| Deployment | Local prototype | Static app plus immutable remote packages |

## Milestone 0: contracts and PXR source fixture

Deliverables:

- Experiment package specification.
- Models Parquet specification.
- Structure index specification.
- Exact linkage contract.
- Machine-readable manifest schemas.
- Pinned PXR source manifest and expected results.
- README that states product intent and current limitations.

Exit condition: all JSON examples parse, links are immutable, and documents do
not present PXR as the product boundary.

Status: complete in the specification change that introduced this roadmap.

## Milestone 1: smallest generic end-to-end package

Build one small, source-controlled package with independent mmCIF files.

Application work:

1. Open `cofold-experiment.json` from a local directory or URL.
2. Validate the manifest and both Parquet schemas.
3. Replace `ligand_id` internals with generic `system_id` grouping.
4. Discover all scalar model columns.
5. Generate range, Boolean, category, time, and text filters automatically.
6. Resolve a selected `model_id` through `structures.parquet`.
7. Load the resolved structure in Mol*.
8. Remove campaign IDs and paths from generic components.

Exit condition: a non-PXR experiment opens and supports table-to-3D selection
without application code changes.

Status: implemented through the bundled PXR mini package. Validation with CYP
and a third system is deferred until those data are supplied. Nonzero frames in
shared trajectories and byte-range rendering remain incomplete.

## Milestone 2: preparation and validation tool

Build a CLI-first tool that converts raw experiments into the v1 package.

Minimum commands:

```text
cofold prepare import-source.json --output <directory>
cofold validate <cofold-experiment.json>
```

Responsibilities:

- Map source columns to `model_id`, `system_id`, and `method_id`.
- Preserve all other scalar source columns and types.
- Convert CSV metadata to Parquet when needed.
- Inventory and validate every source structure.
- Resolve protein and primary-ligand entities without silent guessing.
- Convert archives into interactive structure records.
- Emit `structures.parquet`, hashes, counts, and a validation report.
- Resume interrupted work without changing a completed revision.

Exit condition: zero missing, duplicate, orphan, corrupt, or ambiguous records
for a conforming output package.

## Milestone 3: PXR prepared test package

Use `examples/pxr/import-source.json` as the first scale adapter.

Work:

1. Verify all pinned source hashes.
2. Convert `ligand_id` to the prepared `system_id` role.
3. Preserve all 119 model columns.
4. Convert all five `.tar.zst` archives to the selected runtime layout.
5. Produce one structure-index row for every one of 92,000 model IDs.
6. Publish the immutable prepared package outside the Git repository.
7. Add its manifest URL to the README and application example menu.

Exit condition: any PXR table or plot selection can load its exact structure;
no PXR identifier exists in generic UI or repository code.

## Milestone 4: DataWarrior-like metadata exploration

Complete the analytical interaction model:

- Virtualized table with column search and saved layouts.
- Histograms inside numeric range filters.
- Category controls with counts and search.
- Explicit null filtering.
- Boolean and date/time controls.
- Compound AND/OR/NOT filters.
- Linked plot, table, system, and structure selections.
- Lazy column statistics and bounded caches.
- Query cancellation without molecular-scene rebuilds.

Exit condition: PXR-scale filtering remains interactive and all supported
custom scalar columns can become controls without a code edit.

## Milestone 5: structure scale and scientific views

- Benchmark independent objects, trajectories, and byte-range shards.
- Implement bounded structure and coordinate caches.
- Preserve camera and representations across model changes.
- Support deterministic system cohorts and explicit selected/materialized
  counts.
- Add reference-structure linkage and precomputed transforms.
- Test topology mismatches, missing entities, corrupt records, and cancellation.

Exit condition: PXR and both non-PXR fixtures meet recorded memory and latency
budgets with scientifically truthful selection state.

## Milestone 6: deployable release

- Host the static application.
- Open immutable remote experiment manifests.
- Publish the prepared PXR example and a small quick-start package.
- Document CORS, range, caching, and integrity requirements.
- Add import diagnostics, recovery, accessibility, and browser compatibility
  tests.
- Add continuous type, unit, package-validation, and production-build checks.

## Deployable definition

The project is deployable only when all statements are true:

- A user can open a conforming package without editing code.
- Every model row resolves to its exact primary structure.
- Arbitrary supported scalar metadata fields receive useful controls.
- PXR and at least two non-PXR packages pass the same tests.
- Generic code contains no PXR ligand IDs, archive names, or method grid rules.
- Invalid packages fail with a concise validation report.
- Published artifacts are immutable, hash-verified, and partially retrievable.
- README links to a working hosted example.

## Deliberately deferred

- General plugin execution.
- Arbitrary external joins.
- Browser extraction of whole compressed method archives.
- Interactive scientific alignment without an explicit recipe.
- Multi-user collaboration.
