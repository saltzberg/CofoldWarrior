# Cofold Explorer v0

Cofold Explorer is a local-first browser application for exploring protein-ligand
cofolding ensembles. This v0 is optimized around the reference dataset:

- 92,000 model records
- 184 ligands
- 5 methods × 20 seeds × 5 samples
- 500 records per selected ligand
- proteins near 300 residues

The app queries the real Parquet metadata directly in DuckDB-Wasm, keeps the full
500-record ligand scope visible, and chooses a deterministic 50-record detail
cohort for structure work. It provides linked, configurable 2D and distribution
views, dense filters, a paged model table, cohort controls, and an always-on Mol*
cofold-ensemble viewer. The default 3D overview uses one representative protein
backbone plus all 500 aligned ligand poses for `x00011-1`. Its coordinates are
stored as a 46 KB 16-bit asset. A shared-topology/DCD sample retains individual
selected-model drill-down for the 100 Boltz2 predictions.

The bundled 3D data covers only `x00011-1`. Selecting another ligand clears the
viewer and reports that structures are unavailable; it never presents the
sample as the selected ligand.

## Run

Requirements: Node.js 20.19 or newer.

```powershell
npm install
npm run dev
```

Then open the local URL printed by Vite. The app attempts to load the pinned
reference Parquet file from Hugging Face. If remote loading is unavailable, use
**Open local Parquet** or **Use demo data**.

## Verify

```powershell
npm run typecheck
npm test
npm run build
```

## v0 boundary

This cut deliberately does not optimize for 2,000-residue structures. It also
does not extract the five multi-gigabyte `.tar.zst` structure archives in the
browser. The included real cofold sample exercises simultaneous display of 500
ligand poses against one backbone; arbitrary full-model access still requires
an indexed structure store.

See [docs/V0_SCOPE.md](docs/V0_SCOPE.md),
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and
[docs/DATA_QUALITY.md](docs/DATA_QUALITY.md).
