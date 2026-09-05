# Model-to-structure linkage v1

## Join rule

The exact join is:

```sql
models.model_id = structures.model_id
```

`model_id` is the only portable identity used for this link. Filenames, row
numbers, Parquet order, methods, seeds, and samples are not identity.

## Cardinality

V1 requires a strict one-to-one relation:

- Each row in `models.parquet` has one primary structure record.
- Each row in `structures.parquet` belongs to one models row.
- Both tables contain the same unique set of `model_id` values.

Multiple visual representations of one model are storage details of one
structure record. Multiple scientifically distinct predictions require
different model rows and IDs.

## Required validation

Preparation performs a full outer join and reports:

| Check | Required result |
|---|---:|
| Models without structures | 0 |
| Structures without models | 0 |
| Duplicate model IDs in models | 0 |
| Duplicate model IDs in structures | 0 |
| Unreadable structure records | 0 |
| Ambiguous primary ligand mappings | 0 |

The prepared experiment is not published if any required count is non-zero.
Raw imports MAY quarantine failures, but the quarantine remains explicit and is
not part of a conforming published revision.

## Path independence

This is valid:

```text
model_id: prediction-000042
structure_uri: structures/shard-08/model.cif
```

Renaming or repacking the file does not change `model_id`. Changing scientific
content while retaining the same experiment revision is invalid.

## Trajectory frames

For `trajectory_frame` storage, the structure record contains the topology URI,
coordinate URI, and zero-based frame index. Together they identify the bytes
for that model. Atom count and atom order MUST match the declared topology.

## References

Experimental or comparison structures do not use model IDs. An optional
references table uses `reference_id` and `system_id`. A models row may name a
`reference_id`, but that link is independent from its primary predicted
structure.

## Runtime behavior

Selecting a table row or plot point passes its `model_id` to the structure
repository. The repository resolves the matching structure record, validates
the declared location, and loads it. UI components MUST NOT contain campaign
IDs or construct structure paths from naming conventions.

