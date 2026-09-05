# Current PXR prototype architecture

This document describes the current implementation, not the intended general
architecture. See [the v1 specification](spec/README.md) and
[roadmap](ROADMAP.md).

The app is a static Vite/React application. DuckDB-Wasm executes Parquet scans in
its own Web Worker. Only the columns needed by each view cross into React.

```text
remote/local Parquet
        |
        v
DuckDB-Wasm worker -- schema + aggregates + paged rows
        |                         |
        v                         v
 linked Canvas plots         virtual-sized table
        \                         /
         \---- selected model ---/
                    |
              ligand scope (all)
                    |
        deterministic detail cohort (50/100)

500 source cofolds -- Cα align -- 16-bit quantized coordinates
                    |
        1 protein backbone + 500 ligand poses
                    |
              1 Mol* structure
```

The reference source archives remain cold storage. v0 bundles a 46 KB coordinate
asset and a 59 KB manifest for the 500-pose `x00011-1` overview. Each source
model is rigidly aligned to the representative backbone using all 293 Cα atoms;
only its 13 ligand atoms are retained. The one displayed protein retains only
N/CA/C/O atoms. The browser decodes the 16-bit coordinates and creates one
Mol* structure, avoiding 500 protein cartoons and 500 Mol* state trees.

The original shared-topology DCD assets remain for the 100 Boltz2 selected-model
drill-downs. The failed 500-model BCIF experiment is retained under
`data/benchmarks/` and is not part of the production payload.

Performance choices for the target HP Spectre x360 include capped plot pixel
density, batched Canvas drawing, bounded query results, debounced filtering,
one batched ligand representation, and a single shared Mol* canvas.
