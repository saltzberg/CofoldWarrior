import { describe, expect, it } from "vitest";
import { resolveDatasetSchema } from "./schema";

describe("resolveDatasetSchema", () => {
  it("maps reference identity and optional fields while retaining numeric metrics", () => {
    const schema = resolveDatasetSchema([
      { name: "model_id", type: "VARCHAR", numeric: false },
      { name: "ligand_id", type: "VARCHAR", numeric: false },
      { name: "method_id", type: "VARCHAR", numeric: false },
      { name: "seed_ordinal", type: "INTEGER", numeric: true },
      { name: "protein_ligand_iptm", type: "DOUBLE", numeric: true },
      { name: "ligand_centroid_distance_to_truth_a", type: "DOUBLE", numeric: true },
    ]);

    expect(schema.fields).toMatchObject({
      modelId: "model_id",
      ligandId: "ligand_id",
      method: "method_id",
      seed: "seed_ordinal",
      confidence: "protein_ligand_iptm",
    });
    expect(schema.numericColumns).toEqual([
      "protein_ligand_iptm",
      "ligand_centroid_distance_to_truth_a",
    ]);
  });

  it("rejects a table without stable identity fields", () => {
    expect(() =>
      resolveDatasetSchema([{ name: "score", type: "DOUBLE", numeric: true }]),
    ).toThrow("missing required identity fields");
  });
});
