# Bundled cofold rendering samples

`overviews/x00011-1/` contains the production overview for all 500 predictions
for ligand `x00011-1`: 100 poses from each of five methods, aligned by the 293
protein Cα atoms to one Boltz2 reference backbone. The browser receives:

- `coordinates.q16`: 46,096 bytes of global per-axis 16-bit coordinates
- `manifest.json`: compact topology, pose identity, alignment, and decoding data

The rendered model has 1,172 protein backbone atoms and 6,500 ligand atoms.
The maximum coordinate error introduced by quantization is 0.000721 Å. Rebuild
the assets with `npm run build:overview500`.

`ensembles/x00011-1-boltz2/` contains one shared topology and one small DCD file
per aligned Boltz2 prediction for ligand `x00011-1` (20 seeds × 5 samples). It
supports selected-model drill-down without redundant aggregate DCD files. The
source CIFs were extracted from:

`structures/boltz2.tar.zst`

Dataset: `dargason/structure184-five-method-cofolding`  
Pinned commit: `bb298599b1def36437d5aa1c6adcab6aabe27d84`  
License: CC BY 4.0

The source CIFs remain under `data/structure-sources/`; they are not copied into
the browser build.
