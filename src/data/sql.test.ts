import { describe, expect, it } from "vitest";
import type { DatasetSchema } from "../domain/types";
import { describeColumn } from "./schema";
import { buildWhere, quoteIdentifier, quoteString } from "./sql";

const schema: DatasetSchema = {
  columns: [
    describeColumn("model_id", "VARCHAR"),
    describeColumn("system_id", "VARCHAR"),
    describeColumn("method_id", "VARCHAR"),
    describeColumn("score", "DOUBLE"),
    describeColumn("passed", "BOOLEAN"),
    describeColumn("stage", "VARCHAR"),
  ],
  numericColumns: ["score"],
  filterableColumns: ["score", "passed", "stage"],
  fields: {
    modelId: "model_id",
    systemId: "system_id",
    method: "method_id",
    confidence: "score",
  },
};

describe("SQL helpers", () => {
  it("escapes identifiers and values", () => {
    expect(quoteIdentifier('odd"name')).toBe('"odd""name"');
    expect(quoteString("O'Brien")).toBe("'O''Brien'");
  });

  it("builds typed filters from discovered fields", () => {
    const result = buildWhere(schema, {
      methods: ["method-a"],
      systemSearch: "SYS",
      columns: [
        { field: "score", kind: "range", min: 0.7, max: 0.9 },
        { field: "passed", kind: "boolean", values: [true], includeNull: false },
        { field: "stage", kind: "category", values: ["O'Brien"], includeNull: true },
      ],
    });

    expect(result).toContain('"method_id" IN (\'method-a\')');
    expect(result).toContain('CAST("score" AS DOUBLE) >= 0.7');
    expect(result).toContain('"passed" IN (TRUE)');
    expect(result).toContain("O''Brien");
    expect(result).toContain('CAST("system_id" AS VARCHAR) ILIKE \'%SYS%\'');
  });

  it("treats an empty method selection as an empty result", () => {
    const result = buildWhere(schema, { methods: [], systemSearch: "", columns: [] });
    expect(result).toBe("WHERE FALSE");
  });
});
