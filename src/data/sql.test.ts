import { describe, expect, it } from "vitest";
import type { DatasetSchema } from "../domain/types";
import { buildWhere, quoteIdentifier, quoteString } from "./sql";

const schema: DatasetSchema = {
  columns: [
    { name: "model_id", type: "VARCHAR", numeric: false },
    { name: "ligand_id", type: "VARCHAR", numeric: false },
    { name: "method_id", type: "VARCHAR", numeric: false },
    { name: "score", type: "DOUBLE", numeric: true },
  ],
  numericColumns: ["score"],
  fields: {
    modelId: "model_id",
    ligandId: "ligand_id",
    method: "method_id",
    confidence: "score",
  },
};

describe("SQL helpers", () => {
  it("escapes identifiers and values", () => {
    expect(quoteIdentifier('odd"name')).toBe('"odd""name"');
    expect(quoteString("O'Brien")).toBe("'O''Brien'");
  });

  it("builds bounded filters from discovered fields", () => {
    const result = buildWhere(schema, {
      methods: ["method-a"],
      minConfidence: 0.7,
      ligandSearch: "LIG",
    });

    expect(result).toContain('"method_id" IN (\'method-a\')');
    expect(result).toContain('"score" >= 0.7');
    expect(result).toContain('CAST("ligand_id" AS VARCHAR) ILIKE \'%LIG%\'');
  });

  it("treats an empty method selection as an empty result", () => {
    const result = buildWhere(schema, {
      methods: [],
      minConfidence: null,
      ligandSearch: "",
    });

    expect(result).toBe("WHERE FALSE");
  });
});
