# Structure index and files v1

## Purpose

`structures.parquet` resolves every `model_id` to one primary cofolded
structure. It separates scientific identity from storage layout.

## Common columns

| Column | Type | Null | Meaning |
|---|---|---:|---|
| `model_id` | UTF-8 string | No | Foreign key to `models.parquet` |
| `storage_kind` | UTF-8 string | No | `object`, `trajectory_frame`, or `byte_range` |
| `coordinate_units` | UTF-8 string | No | Must be `angstrom` in a prepared package |
| `topology_id` | UTF-8 string | Yes | Validated topology group |
| `atom_count` | INT64 | Yes | Expected decoded atom count |
| `ligand_selector` | UTF-8 JSON | Conditional | Explicit primary ligand selector |

URI, hash, and offset fields depend on `storage_kind`. Unused variant columns
are null.

## `object` storage

One independently retrievable object contains one complete model.

Required fields:

| Column | Type |
|---|---|
| `structure_uri` | UTF-8 string |
| `structure_format` | `mmcif`, `bcif`, or `pdb` |
| `structure_sha256` | UTF-8 `sha256:<hex>` |
| `structure_bytes` | INT64 |

mmCIF or BCIF is preferred. PDB is supported for compatibility but may lose
chemical and identifier detail.

## `trajectory_frame` storage

One topology and coordinate object represent one or more models. Each index row
selects one frame.

Required fields:

| Column | Type |
|---|---|
| `topology_uri` | UTF-8 string |
| `topology_format` | `mmcif`, `bcif`, or `pdb` |
| `topology_sha256` | UTF-8 `sha256:<hex>` |
| `coordinates_uri` | UTF-8 string |
| `coordinates_format` | `dcd` or `xtc` |
| `coordinates_sha256` | UTF-8 `sha256:<hex>` |
| `frame_index` | INT64, zero based |

All frames sharing a topology MUST have identical atom count and atom order.

## `byte_range` storage

One independently compressed record is stored inside a range-addressable
object. This form supports large published collections without one file per
model.

Required fields:

| Column | Type |
|---|---|
| `structure_uri` | UTF-8 string |
| `byte_offset` | INT64, zero based |
| `byte_length` | INT64 |
| `record_codec` | UTF-8 string |
| `structure_format` | `mmcif`, `bcif`, or a versioned Cofold format |
| `structure_sha256` | Hash of the stored record bytes |

Offsets refer to stored bytes. Whole-object dynamic compression is invalid
because it changes range meaning.

## Entity identification

The structure is the complete predicted assembly. Protein polymers use standard
mmCIF/PDB entity classification where possible.

`ligand_selector` is a JSON object using stable coordinate identifiers, for
example:

```json
{
  "label_asym_id": "B",
  "component_id": "LIG",
  "instance": 1
}
```

The selector MAY use `label_entity_id`, `label_asym_id`, `auth_asym_id`,
`component_id`, and a one-based instance number.

The selector is required when the structure contains more than one plausible
primary ligand. Preparation MUST resolve it to exactly one ligand instance.
It MUST NOT select the first non-polymer silently. Waters, ions, cofactors,
alternate locations, and multiple ligand copies require explicit import rules.

## URI rules

- Relative URIs resolve from `cofold-experiment.json`.
- HTTPS URIs are allowed for immutable remote objects.
- Absolute local paths and path traversal are invalid in prepared packages.
- URI strings are provenance and location, not model identity.

## Raw input formats

The preparation tool accepts common source objects such as mmCIF, PDB, and BCIF.
It MAY accept method archives and program-specific layouts through an import
manifest or adapter.

`.tar.zst` archives are accepted only as preparation inputs. They MUST be
converted to `object`, `trajectory_frame`, or `byte_range` records before
interactive use.

## Scientific validation

Preparation MUST check:

- File existence, declared format, and hash.
- Finite coordinates and declared units.
- Model-to-structure identity coverage.
- Entity and primary-ligand resolution.
- Atom count and trajectory topology consistency.
- Duplicate or missing IDs.
- Unsupported alternate-location or multi-ligand ambiguity.

Alignment is not inferred silently. If structures need a common frame, the
preparation recipe records the source frame, target frame, transform, atom
selection, software, and failure policy.

## References

Reference structures use the same storage variants in a separate optional
`references.parquet` table. They use `reference_id` and `system_id` rather than
pretending to be predicted models.
