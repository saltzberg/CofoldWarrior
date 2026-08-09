import type { ColumnInfo, DatasetSchema, FieldMap } from "../domain/types";

const REQUIRED_CANDIDATES = {
  modelId: ["model_id", "id"],
  ligandId: ["ligand_id", "ligand", "target_id"],
  method: ["method_id", "method", "source_group"],
} as const;

const OPTIONAL_CANDIDATES = {
  seed: ["seed_ordinal", "native_seed", "seed"],
  sample: ["sample_index", "native_sample_index", "sample"],
  structureArchive: ["structure_archive", "archive"],
  structureMember: ["structure_member", "member", "structure_path"],
  confidence: [
    "protein_ligand_iptm",
    "iptm",
    "confidence",
    "ranking_confidence",
    "model_confidence",
  ],
} as const;

function findColumn(columns: ColumnInfo[], candidates: readonly string[]): string | undefined {
  const names = new Map(columns.map((column) => [column.name.toLowerCase(), column.name]));
  for (const candidate of candidates) {
    const match = names.get(candidate.toLowerCase());
    if (match) return match;
  }
  return undefined;
}

export function isNumericDuckDbType(type: string): boolean {
  return /^(U?TINYINT|U?SMALLINT|U?INTEGER|U?BIGINT|HUGEINT|FLOAT|DOUBLE|REAL|DECIMAL)/i.test(
    type,
  );
}

export function resolveDatasetSchema(columns: ColumnInfo[]): DatasetSchema {
  const required = Object.fromEntries(
    Object.entries(REQUIRED_CANDIDATES).map(([key, candidates]) => [
      key,
      findColumn(columns, candidates),
    ]),
  ) as Partial<FieldMap>;

  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(
      `Dataset is missing required identity fields: ${missing.join(", ")}. ` +
        "Expected model_id, ligand_id, and method_id (or documented aliases).",
    );
  }

  const optional = Object.fromEntries(
    Object.entries(OPTIONAL_CANDIDATES).map(([key, candidates]) => [
      key,
      findColumn(columns, candidates),
    ]),
  ) as Partial<FieldMap>;

  const identityFields = new Set([
    required.modelId,
    required.ligandId,
    required.method,
    optional.seed,
    optional.sample,
  ]);
  const numericColumns = columns
    .filter((column) => column.numeric && !identityFields.has(column.name))
    .map((column) => column.name);

  return {
    columns,
    fields: {
      modelId: required.modelId!,
      ligandId: required.ligandId!,
      method: required.method!,
      ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value)),
    },
    numericColumns,
  };
}
