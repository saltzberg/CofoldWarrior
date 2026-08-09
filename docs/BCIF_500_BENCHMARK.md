# 500-model BCIF benchmark

Captured 2026-07-29 on the target HP Spectre x360 13t-aw200 using the compact
Mol* pane (`pixelScale: 0.75`, low-power WebGL, protein cartoon, ligand tubes).

## Cohort

- Ligand: `x00011-1`
- Methods: Boltz2, Chai1, ESMFold2, OpenFold3, Protenix
- Models: 500
- Source CIF size: 97,254,988 bytes
- Atom topologies: 2
  - 400 models: 2,374 atoms
  - 100 Protenix models: 2,375 atoms
- Difference: Protenix includes terminal atom `SER 293 OXT`

Ligand atom names differ by method. The converter validates graph isomorphism
and maps each method's ligand atoms onto one canonical 13-atom ligand topology.

## Artifacts

| Models | BCIF bytes |
|---:|---:|
| 100 | 6,403,748 |
| 500 | 44,064,618 |

For historical comparison, the 100-model topology plus aggregate DCD benchmark
transfer was 3,044,003 bytes.

## Browser results

| Input | Load time | Result |
|---|---:|---|
| 100-model DCD | 5.1 s | Rendered |
| 100-model BCIF | 5.7 s | Rendered |
| 500-model BCIF | 150.3 s | Load completed; WebGL viewport blank |

After the 500-model load, clearing back to 100 models did not restore rendering;
a page reload was required. Process working-set readings did not show an
out-of-memory termination. The observed failure is consistent with WebGL
context/representation capacity and main-thread representation construction,
not BCIF parsing failure.

## Decision

Retain BCIF as an offline benchmark artifact, not a normal UI option. The
production overview now uses the 16-bit one-backbone/500-ligand representation
described in `Q16_500_BENCHMARK.md`. Shared-topology DCD remains only for
selected-model drill-down.

Rebuild with:

```powershell
npm run fetch:cohort500
npm run build:bcif500
```
