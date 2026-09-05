# 16-bit 500-pose overview benchmark

> Historical prototype benchmark. The Q16 runtime and browser assets were
> removed when structure loading moved to the generic v1 index.

Captured 2026-07-29 on the target HP Spectre x360 13t-aw200.

## Representation

- 500 ligand poses: 100 each from Boltz2, Chai1, ESMFold2, OpenFold3, Protenix
- One representative Boltz2 protein backbone
- Protein atoms retained: N, CA, C, O (1,172 atoms)
- Ligand atoms retained: 500 × 13 (6,500 atoms)
- Total rendered atoms: 7,672
- One Mol* model and one batched ligand representation

Every source model is rigidly aligned to the representative protein using 293
Cα atoms before its ligand coordinates are extracted. Mean alignment RMSD is
1.148 Å; the maximum is 5.821 Å.

Coordinates are quantized globally per axis to unsigned 16-bit integers. The
maximum possible three-dimensional quantization error is 0.000721 Å.

## Payload

| Asset | Bytes |
|---|---:|
| `coordinates.q16` | 46,096 |
| `manifest.json` | 58,603 |
| Total | 104,699 |

The 500 source CIFs total 97,254,988 bytes. The overview assets are 929×
smaller. The failed 500-model BCIF was 44,064,618 bytes.

## Browser result

| Test | Load time | Result |
|---|---:|---|
| Clean 500-pose overview, run 1 | 5.7 s | Rendered |
| Clean 500-pose overview, run 2 | 4.7 s | Rendered |
| Selected full Boltz2 model | 0.3 s | Rendered |
| Return from selected model to overview | 4.8 s | Rendered |

The viewer remained interactive, ligand/protein picking worked, maximization
worked, and no browser warnings or errors were recorded.

Repeatedly destroying and rebuilding progressively larger 100/250/500
representations can still stall Mol* cleanup. The production UI therefore loads
the 500-pose overview once instead of exposing that benchmark loop.

The campaign-specific builder was removed with the obsolete runtime path.
