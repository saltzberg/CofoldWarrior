# Models Parquet table v1

## Row meaning

`models.parquet` contains one row per predicted cofolded structure.

The table is deliberately narrow at its core and open-ended elsewhere. Users
may supply hundreds or thousands of additional measurements without changing
the application schema.

## Required columns

| Column | Parquet logical type | Null | Meaning |
|---|---|---:|---|
| `model_id` | UTF-8 string | No | Unique opaque prediction ID |
| `system_id` | UTF-8 string | No | Input complex or system being predicted |
| `method_id` | UTF-8 string | No | Predictor or workflow identity |

`system_id` replaces campaign-specific grouping assumptions. For the PXR test
case, the importer maps `ligand_id` to `system_id`.

## Recommended standard columns

| Column | Preferred type | Meaning |
|---|---|---|
| `target_id` | UTF-8 string | Protein or target identity |
| `ligand_id` | UTF-8 string | Chemical identity or prepared state |
| `seed` | INT64 | Predictor seed |
| `sample_index` | INT32 | Sample within a seed or run |
| `rank` | INT32 | Method-provided rank |
| `confidence` | FLOAT64 | Primary method confidence |
| `reference_id` | UTF-8 string | Optional comparison reference |

These names have shared meaning when present. They are not all required.

## Custom columns

- Any number of additional scalar columns MAY be present.
- Original names and physical types MUST be preserved.
- Names MUST be unique without relying on letter case.
- Names beginning with `_cofold_` are reserved.
- Nested, list, map, and binary columns are table-only in v1. They do not get
  automatic filters or plot controls.
- A custom column MAY be nullable.
- Required identity columns MUST NOT be nullable.

Supported scalar types include signed and unsigned integers, floating point,
decimal, Boolean, UTF-8 string, date, timestamp, and dictionary-encoded forms.

## Automatic controls

The dashboard derives controls from Parquet types and observed cardinality.

| Data class | Default control |
|---|---|
| Integer, float, decimal | Range slider with distribution preview |
| Boolean | True / false / null selector |
| Date or timestamp | Time-range control |
| String or dictionary, up to 256 distinct values | Multi-select categories |
| Higher-cardinality string | Text search |
| Unsupported nested or binary value | Table display only |

The manifest may override `auto` with `range`, `category`, `boolean`, `time`,
`search`, or `none`. It may also label numeric identifiers as categorical.

Null values are a separate filter state. NaN is treated as missing for ranges.
Positive and negative infinity are displayed but excluded from finite slider
bounds.

## Efficient discovery

The reader MUST:

1. Read the Parquet schema before scanning values.
2. Use row-group statistics for initial numeric bounds when valid.
3. Compute distinct categories lazily and cache them by dataset revision.
4. Query only columns required by the visible table, plots, and active filters.
5. Keep filtering inside DuckDB or another columnar engine.
6. Cancel stale filter queries.

Producers SHOULD use Zstandard or Snappy compression, dictionary encoding for
repeated strings, useful statistics, and row groups near 64-128 MiB for large
tables. These are performance recommendations, not identity rules.

## Validation

The importer MUST reject:

- Missing required columns.
- Null, empty, or duplicate `model_id` values.
- Null or empty `system_id` or `method_id` values.
- Case-colliding column names.
- A row count that differs from the experiment manifest.

The importer MUST report, per column:

- Physical and logical type.
- Null count.
- Finite minimum and maximum for numeric values.
- Estimated or exact cardinality when computed.
- Chosen automatic control and any override.

## Sidecars

Large optional analyses MAY be separate Parquet tables. Model-level sidecars
join only by `model_id`; system-level sidecars join only by `system_id`.
Duplicate join keys are invalid unless the sidecar contract explicitly defines
a one-to-many relation.

