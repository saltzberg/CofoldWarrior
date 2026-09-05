# Historical PXR v0 scope

This document records the original PXR implementation spike. It is not the
general product scope. See [the v1 specification](spec/README.md) and
[roadmap](ROADMAP.md).

## Main path

1. Load the pinned 92,000-row reference metadata table, or select a compatible
   local Parquet file.
2. Filter the ensemble by method, confidence, and ligand.
3. Inspect linked confidence-vs-geometry scatter and metric distribution views.
4. Select a model in a plot or table.
5. Select a ligand and retain all 500 ligand records as the resolved scope.
6. Derive a deterministic detail cohort of 50 records.
7. For the bundled `x00011-1` sample, display all 500 aligned ligand poses
   against one representative backbone in Mol*.
8. Load an individual selected model when it belongs to that sample.

## Invariants

- Selecting a ligand resolves all matching records; the UI never presents the
  50-record detail cohort as if it were the full result.
- Cohort selection is deterministic for a given filter, metric, direction, and
  limit. `model_id` is the stable final tie-break.
- The detail limit is 50 by default and may be raised to 100.
- Plot and table selection share one `model_id`.
- SQL identifiers come from discovered schema fields; string values are escaped.
- Missing optional fields degrade the affected control instead of preventing
  dataset loading.
- Selecting a ligand without indexed structures clears the sample scene and
  reports that 3D data is unavailable.

## Deferred

- The 2,000-residue stress target
- Browser extraction of `.tar.zst` structure archives
- A generated random-access structure store
- Direct selected-structure loading outside the bundled sample
- Hosted projects, collaboration, and share/fork workflows
- Protein-alignment and residue-mapping authoring tools
- Formula-language authoring beyond choosing discovered numeric columns
