# PXR reference test case

## Role

PXR is the first public scale and rendering fixture for Cofold Explorer. It is
not the product schema. The full campaign remains external; this repository
stores one prepared 100-model subset.

Dataset: [Structure184 Five-Method PXR Cofolding Dataset](https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/tree/bb298599b1def36437d5aa1c6adcab6aabe27d84)

Pinned revision:

```text
bb298599b1def36437d5aa1c6adcab6aabe27d84
```

License: CC BY 4.0.

## Play with the current prototype

```powershell
npm install
npm run dev
```

Open the URL printed by Vite. The application opens the bundled prepared
package automatically:

[PXR mini package manifest](../public/examples/pxr-mini/cofold-experiment.json)

Current expected behavior:

- 100 rows for PXR system `x00011-1`, method `boltz2`.
- The original model columns plus the required `system_id` mapping.
- Type-based filters for numeric, Boolean, category, time, and text columns.
- One structure-index row per model.
- Exact 3D drill-down for every row through the `model_id` join.

This subset exercises the generic package path. The full 92,000-row source
remains the scale fixture and is not yet a prepared interactive package.

## Pinned files

| Artifact | Size | Link |
|---|---:|---|
| Models Parquet: 92,000 rows, 119 columns | 46,121,939 bytes | [Download](https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/resolve/bb298599b1def36437d5aa1c6adcab6aabe27d84/data/models.parquet) |
| Ligands Parquet: 184 rows | 13,427 bytes | [Download](https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/resolve/bb298599b1def36437d5aa1c6adcab6aabe27d84/data/ligands.parquet) |
| Truth structures Parquet: 184 rows | 305,018 bytes | [Download](https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/resolve/bb298599b1def36437d5aa1c6adcab6aabe27d84/data/truth_structures.parquet) |
| PoseBusters sidecar: 91,734 rows, 145 columns | 22,158,206 bytes | [Download](https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/resolve/bb298599b1def36437d5aa1c6adcab6aabe27d84/data/posebusters_full.parquet) |

The five structure archives total about 4.8 GB. Their hashes and immutable
locations are recorded in
[`examples/pxr/import-source.json`](../examples/pxr/import-source.json).

## Raw linkage

The PXR source metadata identifies each structure with:

```text
model_id
structure_archive
structure_member
```

Example:

```text
model_id:          x00011-1__boltz2__seed-01__sample-01
structure_archive: structures/boltz2.tar.zst
structure_member:  boltz2/x00011-1/x00011-1__boltz2__seed-01__sample-01.cif
```

This is a valid raw import mapping. The archives are not suitable for direct
browser retrieval. The planned preparation tool will extract or convert each
member and emit a conforming `structures.parquet` joined by `model_id`.

## Machine-readable fixture

- [Raw source manifest](../examples/pxr/import-source.json)
- [Expected results](../examples/pxr/expected-results.json)

The app reads the prepared experiment manifest. The raw source manifest remains
input for the future preparation CLI.

## Test obligations

PXR remains a required regression fixture for:

- 119-column schema discovery.
- Numeric, Boolean, string, and null filter behavior.
- 92,000-row query and plotting performance.
- Deterministic 500-model system selection.
- One-to-one structure-link preparation.
- Structure retrieval across all five methods.
- Known truth-centroid warnings for `x00086-1` and `x00463-1`.
