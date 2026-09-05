# Cofold Explorer

Cofold Explorer is intended to be a local-first dashboard for exploring a
user's own protein-ligand cofolding experiments. It will link large, flexible
metadata tables to the exact predicted structure represented by each row.

## Status

This repository now has the first generic end-to-end package path. It is still
pre-deployment.

Working now:

- Open a v1 package from a local directory or manifest URL.
- Validate required model identities and the one-to-one structure index.
- Discover scalar columns and create numeric, Boolean, category, time, and text
  filters lazily.
- Resolve a selected `model_id` through `structures.parquet` and load the exact
  object or single-frame trajectory in Mol*.
- Run the same generic path on the bundled 100-model PXR package.

Not working yet:

- A general preparation CLI for raw predictor output.
- Runtime SHA-256 verification of remote artifacts.
- Byte-range rendering and selection of nonzero frames in shared trajectories.
- CYP and other non-PXR validation packages. These are deferred until data is
  supplied.

PXR is a fixture, not the product boundary. Generic UI code contains no PXR
model IDs or path rules.

## Try the PXR reference case

The PXR campaign is the initial scale and rendering test case. It contains
92,000 models and 119 model-level columns. It is public and separate from this
repository.

- [PXR test instructions and expected results](docs/PXR_TEST_CASE.md)
- [Playable 100-model PXR package manifest](public/examples/pxr-mini/cofold-experiment.json)
- [Pinned PXR dataset](https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/tree/bb298599b1def36437d5aa1c6adcab6aabe27d84)

Run the current prototype:

```powershell
npm install
npm run dev
```

The app opens the prepared 100-model PXR package automatically. Select any row
to load its indexed structure. Use **Folder** for a local package or **URL** for
a remote `cofold-experiment.json`.

## Input contracts

The target v1 format is defined here:

- [Specification index](docs/spec/README.md)
- [Experiment package](docs/spec/EXPERIMENT_PACKAGE_V1.md)
- [Models Parquet table](docs/spec/MODELS_PARQUET_V1.md)
- [Structure index and files](docs/spec/STRUCTURES_V1.md)
- [Model-to-structure linkage](docs/spec/LINKING_V1.md)
- [Roadmap from the current prototype](docs/ROADMAP.md)

The core rule is simple: `models.parquet` contains one row per prediction, and
`structures.parquet` contains one matching structure record joined by the exact
opaque `model_id`.

## Verify

```powershell
npm run typecheck
npm test
npm run build
```

## Historical prototype notes

The existing benchmark and v0 documents describe the PXR implementation spike.
They do not define the general product contract.
