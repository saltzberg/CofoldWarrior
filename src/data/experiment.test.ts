import { describe, expect, it } from "vitest";
import type { StructureRecord } from "../domain/types";
import { resolveStructure, validateExperimentManifest } from "./experiment";

const hash = `sha256:${"a".repeat(64)}`;
const manifest = {
  schema_version: "1.0.0",
  experiment_id: "test",
  revision: hash,
  title: "Test package",
  models: { uri: "tables/models.parquet", rows: 1, bytes: 10, sha256: hash },
  structures: { uri: "tables/structures.parquet", rows: 1, bytes: 10, sha256: hash },
  coordinate_units: "angstrom",
  provenance: { license: "CC-BY-4.0" },
};

describe("experiment package", () => {
  it("accepts the v1 manifest essentials", () => {
    expect(validateExperimentManifest(manifest).experiment_id).toBe("test");
  });

  it("rejects an unsupported schema version", () => {
    expect(() => validateExperimentManifest({ ...manifest, schema_version: "2.0.0" })).toThrow(
      "Unsupported experiment schema",
    );
  });

  it("resolves an indexed object without deriving a path from model_id", () => {
    const record: StructureRecord = {
      modelId: "opaque-model",
      storageKind: "object",
      coordinateUnits: "angstrom",
      structureUri: "structures/arbitrary.cif",
      structureFormat: "mmcif",
      topologyUri: null,
      topologyFormat: null,
      coordinatesUri: null,
      coordinatesFormat: null,
      frameIndex: null,
      byteOffset: null,
      byteLength: null,
    };
    expect(resolveStructure(record, (uri) => `https://example.test/${uri}`)).toMatchObject({
      modelId: "opaque-model",
      structureUrl: "https://example.test/structures/arbitrary.cif",
    });
  });
});
