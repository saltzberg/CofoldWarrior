# Cofold experiment specification v1

Status: normative target contract, version `1.0.0`.

The current application does not yet implement this full contract. The roadmap
defines the required migration.

## Documents

1. [Experiment package](EXPERIMENT_PACKAGE_V1.md)
2. [Models Parquet table](MODELS_PARQUET_V1.md)
3. [Structure index and files](STRUCTURES_V1.md)
4. [Model-to-structure linkage](LINKING_V1.md)
5. [Implementation roadmap](../ROADMAP.md)

Machine-readable files:

- [`schemas/experiment.schema.json`](../../schemas/experiment.schema.json)
- [`schemas/import-source.schema.json`](../../schemas/import-source.schema.json)
- [PXR source example](../../examples/pxr/import-source.json)
- [PXR expected test results](../../examples/pxr/expected-results.json)

## Normative language

`MUST`, `MUST NOT`, `SHOULD`, and `MAY` define requirements.

## Stable design decisions

- A prepared experiment is a directory or remote manifest, not an undocumented
  set of files.
- `models.parquet` has three required identity columns and permits arbitrary
  additional scalar columns.
- `structures.parquet` links each model to one primary structure by `model_id`.
- Paths are locations. They are never identity.
- Raw archives are preparation inputs. They are not interactive runtime stores.
- Published artifacts are immutable and hash-verified.
- PXR is a reference fixture. It is not the product schema.

