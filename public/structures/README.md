# Bundled PXR rendering samples

These files are a PXR rendering fixture, not a general experiment input format.
See `docs/spec/` for the target contracts.

The earlier Q16 aggregate overview was removed from the runtime. Its benchmark
remains in `docs/Q16_500_BENCHMARK.md` as historical evidence.

`public/examples/pxr-mini/structures/x00011-1-boltz2/` contains one shared topology and one small DCD file
per aligned Boltz2 prediction for system `x00011-1` (20 seeds × 5 samples).
`structures.parquet` supplies every model path; the UI constructs none. The
source CIFs were extracted from:

`structures/boltz2.tar.zst`

Dataset: `dargason/structure184-five-method-cofolding`  
Pinned commit: `bb298599b1def36437d5aa1c6adcab6aabe27d84`  
License: CC BY 4.0

The source CIFs remain under `data/structure-sources/`; they are not copied into
the browser build.
