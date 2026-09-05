# PXR reference data quality

These observations apply only to the pinned PXR test case described in
[PXR_TEST_CASE.md](PXR_TEST_CASE.md).

## Truth-centroid distance outliers

The pinned 92,000-row reference Parquet contains 1,000 rows where
`ligand_centroid_distance_to_truth_a` is greater than 50 Å. They are exactly the
500 models for each of two ligands:

- `x00086-1`
- `x00463-1`

The affected values range from 60.596 Å to 71.989 Å and occur evenly across all
five methods. Their model-to-1NRL protein alignment RMSDs remain between
0.340 Å and 0.778 Å, so this is not a failure of the app's model alignment.
The stored model ligand centroids also cluster with ordinary records, while the
two stored truth centroids occupy a distant coordinate region.

The app does not calculate this column. It reads and aliases the value already
stored in `models.parquet`. The evidence therefore points to the upstream truth
ligand selection or coordinate transform for those two ligand records.

The v0 does not filter, exclude, or repair the affected evaluation values. When
the pinned remote dataset is active, it labels a selected affected ligand in the
app bar.

## Structure access

Model structures are addressed as members of compressed `.tar.zst` archives.
The browser cannot fetch one member without downloading and expanding its
archive. The viewer therefore includes a precomputed, aligned 500-pose overview
for `x00011-1` plus individual coordinates for its 100 Boltz2 models. Arbitrary
selected models require an indexed structure store.
