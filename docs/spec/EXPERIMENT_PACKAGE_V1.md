# Experiment package v1

## Purpose

A prepared experiment package is the portable unit opened by Cofold Explorer.
It contains metadata, a structure index, and structure objects with no
campaign-specific code.

Raw predictor outputs do not need to match this layout. A preparation tool maps
raw files into this contract.

## Required layout

```text
experiment/
|-- cofold-experiment.json
|-- tables/
|   |-- models.parquet
|   `-- structures.parquet
`-- structures/
    `-- ...
```

Optional tables may include ligands, references, interactions, or generated
metrics. They MUST join through documented stable IDs.

## Root manifest

`cofold-experiment.json` MUST validate against
`schemas/experiment.schema.json`.

Required concepts:

- Schema version.
- Stable experiment ID and title.
- Models table URI, row count, byte count, and SHA-256.
- Structures table URI, row count, byte count, and SHA-256.
- Coordinate units.
- Source provenance and license.

Example shape:

```json
{
  "schema_version": "1.0.0",
  "experiment_id": "example-screen-01",
  "revision": "sha256:<64 lowercase hexadecimal characters>",
  "title": "Example cofolding screen",
  "models": {
    "uri": "tables/models.parquet",
    "rows": 1000,
    "bytes": 123456,
    "sha256": "sha256:<64 lowercase hexadecimal characters>"
  },
  "structures": {
    "uri": "tables/structures.parquet",
    "rows": 1000,
    "bytes": 45678,
    "sha256": "sha256:<64 lowercase hexadecimal characters>"
  },
  "coordinate_units": "angstrom",
  "provenance": {
    "license": "CC-BY-4.0"
  }
}
```

## Identity

- IDs are non-empty, opaque UTF-8 strings.
- IDs MUST NOT be inferred from filenames at read time.
- `model_id` is unique within one experiment revision.
- Repacking or moving a package MUST NOT change IDs.
- A changed models table or structure table creates a new immutable revision.

## Local packages

- Relative URIs resolve from the directory containing
  `cofold-experiment.json`.
- `..` traversal outside the experiment root is invalid.
- Absolute machine paths are invalid in a portable package.
- A local package MAY be distributed as a ZIP, but it is expanded or indexed
  before interactive structure access.

## Remote packages

Remote packages use an HTTPS URL for `cofold-experiment.json`.

The host MUST provide:

- CORS access for the application origin.
- Stable content lengths and validators.
- Byte-range requests for large shared objects.
- Immutable revision URLs.
- Correct content types or explicit formats in the index.

Whole-archive compression such as `.tar.zst` is not an interactive structure
store because one model cannot be fetched independently.

## Column configuration

The manifest MAY configure labels, units, descriptions, filter modes, and score
direction for custom model columns. Unlisted custom columns remain available
and use automatic behavior from their Parquet type.

Configuration changes presentation. It MUST NOT change stored values or types.

## Conformance

A package conforms when:

1. The root manifest validates.
2. Both required Parquet tables validate.
3. Every models row has exactly one matching structure row.
4. Every indexed structure is readable and its declared format is correct.
5. Hashes, byte counts, and row counts match.
6. Entity identification is unambiguous.
7. No required ID is null, empty, or duplicated.
