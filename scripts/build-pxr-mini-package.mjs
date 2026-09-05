import { DuckDBInstance } from "@duckdb/node-api";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageDir = path.join(root, "public", "examples", "pxr-mini");
const tableDir = path.join(packageDir, "tables");
const structureDir = path.join(packageDir, "structures", "x00011-1-boltz2");
const modelDir = path.join(structureDir, "models");
const sourceRevision = "bb298599b1def36437d5aa1c6adcab6aabe27d84";
const sourceUrl = `https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/resolve/${sourceRevision}/data/models.parquet`;

function sha256(buffer) {
  return `sha256:${createHash("sha256").update(buffer).digest("hex")}`;
}

function sqlPath(value) {
  return value.replaceAll("\\", "/").replaceAll("'", "''");
}

await mkdir(tableDir, { recursive: true });
const response = await fetch(sourceUrl);
if (!response.ok) throw new Error(`PXR metadata download failed: HTTP ${response.status}`);
const sourceBuffer = new Uint8Array(await response.arrayBuffer());
const sourcePath = path.join(tableDir, ".pxr-source.parquet");
const modelsPath = path.join(tableDir, "models.parquet");
const structuresPath = path.join(tableDir, "structures.parquet");
await writeFile(sourcePath, sourceBuffer);

const database = await DuckDBInstance.create();
const connection = await database.connect();
await connection.run(`
  CREATE TABLE models AS
  SELECT
    model_id,
    CAST(ligand_id AS VARCHAR) AS system_id,
    method_id,
    * EXCLUDE (model_id, ligand_id, method_id),
    ligand_id
  FROM read_parquet('${sqlPath(sourcePath)}')
  WHERE ligand_id = 'x00011-1' AND method_id = 'boltz2'
  ORDER BY model_id
`);
const countResult = await connection.runAndReadAll("SELECT count(*)::INTEGER AS n FROM models");
const count = Number(countResult.getRowsJS()[0][0]);
if (count !== 100) throw new Error(`Expected 100 PXR example models; found ${count}.`);

await connection.run(`
  CREATE TABLE structures (
    model_id VARCHAR NOT NULL,
    storage_kind VARCHAR NOT NULL,
    coordinate_units VARCHAR NOT NULL,
    topology_id VARCHAR,
    atom_count BIGINT,
    ligand_selector VARCHAR,
    structure_uri VARCHAR,
    structure_format VARCHAR,
    structure_sha256 VARCHAR,
    structure_bytes BIGINT,
    topology_uri VARCHAR,
    topology_format VARCHAR,
    topology_sha256 VARCHAR,
    coordinates_uri VARCHAR,
    coordinates_format VARCHAR,
    coordinates_sha256 VARCHAR,
    frame_index BIGINT,
    byte_offset BIGINT,
    byte_length BIGINT,
    record_codec VARCHAR
  )
`);

const topology = await readFile(path.join(structureDir, "topology.cif"));
const topologyHash = sha256(topology);
const modelFiles = (await readdir(modelDir)).filter((name) => name.endsWith(".dcd")).sort();
if (modelFiles.length !== 100) throw new Error(`Expected 100 DCD files; found ${modelFiles.length}.`);
const insert = await connection.prepare(`
  INSERT INTO structures (
    model_id, storage_kind, coordinate_units, topology_id,
    topology_uri, topology_format, topology_sha256,
    coordinates_uri, coordinates_format, coordinates_sha256, frame_index
  ) VALUES (?, 'trajectory_frame', 'angstrom', 'x00011-1-boltz2',
    'structures/x00011-1-boltz2/topology.cif', 'mmcif', ?, ?, 'dcd', ?, 0)
`);
for (const name of modelFiles) {
  const modelId = name.slice(0, -4);
  const coordinates = await readFile(path.join(modelDir, name));
  insert.clearBindings();
  insert.bindVarchar(1, modelId);
  insert.bindVarchar(2, topologyHash);
  insert.bindVarchar(3, `structures/x00011-1-boltz2/models/${name}`);
  insert.bindVarchar(4, sha256(coordinates));
  await insert.run();
}
insert.destroySync();

const linkageResult = await connection.runAndReadAll(`
  SELECT
    (SELECT count(*)::INTEGER FROM models m LEFT JOIN structures s USING (model_id)
      WHERE s.model_id IS NULL) AS missing,
    (SELECT count(*)::INTEGER FROM structures s LEFT JOIN models m USING (model_id)
      WHERE m.model_id IS NULL) AS orphaned
`);
const [missing, orphaned] = linkageResult.getRowsJS()[0].map(Number);
if (missing !== 0 || orphaned !== 0) {
  throw new Error(`Invalid PXR linkage: ${missing} missing, ${orphaned} orphaned.`);
}

await connection.run(`COPY models TO '${sqlPath(modelsPath)}' (FORMAT PARQUET, COMPRESSION ZSTD)`);
await connection.run(`COPY structures TO '${sqlPath(structuresPath)}' (FORMAT PARQUET, COMPRESSION ZSTD)`);
const models = await readFile(modelsPath);
const structures = await readFile(structuresPath);

const modelsHash = sha256(models);
const structuresHash = sha256(structures);
const revision = sha256(Buffer.from(`${modelsHash}\n${structuresHash}\n`));
const manifest = {
  $schema: "https://raw.githubusercontent.com/saltzberg/CofoldWarrior/main/schemas/experiment.schema.json",
  schema_version: "1.0.0",
  experiment_id: "pxr-x00011-boltz2-mini",
  revision,
  title: "PXR x00011-1 / Boltz-2 example",
  description: "A 100-model prepared package used to test the generic dashboard contract.",
  models: {
    uri: "tables/models.parquet",
    rows: 100,
    bytes: models.byteLength,
    sha256: modelsHash,
  },
  structures: {
    uri: "tables/structures.parquet",
    rows: 100,
    bytes: structures.byteLength,
    sha256: structuresHash,
  },
  coordinate_units: "angstrom",
  provenance: {
    source_uri: "https://huggingface.co/datasets/dargason/structure184-five-method-cofolding",
    source_revision: sourceRevision,
    license: "CC-BY-4.0",
    created: "2026-08-09T00:00:00Z",
    preparation_tool: "scripts/build-pxr-mini-package.mjs",
    preparation_version: "1.0.0",
  },
};
await writeFile(
  path.join(packageDir, "cofold-experiment.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
);

connection.closeSync();
database.closeSync();
await rm(sourcePath);
console.log(`Built ${manifest.title}: ${models.byteLength} + ${structures.byteLength} bytes`);
