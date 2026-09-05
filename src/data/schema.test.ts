import { describe, expect, it } from "vitest";
import { describeColumn, resolveDatasetSchema } from "./schema";

describe("resolveDatasetSchema", () => {
  it("maps the standard identity and discovers scalar controls", () => {
    const schema = resolveDatasetSchema([
      describeColumn("model_id", "VARCHAR"),
      describeColumn("system_id", "VARCHAR"),
      describeColumn("method_id", "VARCHAR"),
      describeColumn("seed", "INTEGER"),
      describeColumn("confidence", "DOUBLE"),
      describeColumn("passed", "BOOLEAN"),
      describeColumn("created", "TIMESTAMP"),
      describeColumn("stage", "VARCHAR"),
    ]);

    expect(schema.fields).toMatchObject({
      modelId: "model_id",
      systemId: "system_id",
      method: "method_id",
      seed: "seed",
      confidence: "confidence",
    });
    expect(schema.numericColumns).toEqual(["confidence"]);
    expect(schema.filterableColumns).toEqual([
      "seed",
      "confidence",
      "passed",
      "created",
      "stage",
    ]);
  });

  it("accepts legacy ligand_id as the system identity for PXR", () => {
    const schema = resolveDatasetSchema([
      describeColumn("model_id", "VARCHAR"),
      describeColumn("ligand_id", "VARCHAR"),
      describeColumn("method_id", "VARCHAR"),
      describeColumn("score", "DOUBLE"),
    ]);
    expect(schema.fields.systemId).toBe("ligand_id");
  });

  it("rejects a table without stable identity fields", () => {
    expect(() => resolveDatasetSchema([describeColumn("score", "DOUBLE")])).toThrow(
      "missing required identity fields",
    );
  });
});
