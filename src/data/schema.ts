import type {
  ColumnConfig,
  ColumnInfo,
  ColumnKind,
  DatasetSchema,
  FieldMap,
  FilterKind,
} from "../domain/types";

const REQUIRED_CANDIDATES = {
  modelId: ["model_id", "id"],
  systemId: ["system_id", "ligand_id", "ligand", "target_id"],
  method: ["method_id", "method", "source_group"],
} as const;

const OPTIONAL_CANDIDATES = {
  seed: ["seed", "seed_ordinal", "native_seed"],
  sample: ["sample_index", "native_sample_index", "sample"],
  confidence: [
    "confidence",
    "protein_ligand_iptm",
    "iptm",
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

export function classifyDuckDbType(type: string): ColumnKind {
  if (isNumericDuckDbType(type)) return "number";
  if (/^BOOLEAN$/i.test(type)) return "boolean";
  if (/^(DATE|TIMESTAMP|TIMESTAMP_TZ|TIMESTAMP WITH TIME ZONE)/i.test(type)) return "time";
  if (/^(VARCHAR|CHAR|BPCHAR|STRING|ENUM|UUID)/i.test(type)) return "string";
  return "unsupported";
}

function automaticFilter(kind: ColumnKind): FilterKind {
  if (kind === "number") return "range";
  if (kind === "boolean") return "boolean";
  if (kind === "time") return "time";
  if (kind === "string") return "auto";
  return "none";
}

export function describeColumn(
  name: string,
  type: string,
  config?: ColumnConfig,
): ColumnInfo {
  const kind = classifyDuckDbType(type);
  const requested = config?.filter;
  if (requested === "range" && kind !== "number") {
    throw new Error(`${name} cannot use a range filter because its type is ${type}.`);
  }
  if (requested === "boolean" && kind !== "boolean") {
    throw new Error(`${name} cannot use a Boolean filter because its type is ${type}.`);
  }
  if (requested === "time" && kind !== "time") {
    throw new Error(`${name} cannot use a time filter because its type is ${type}.`);
  }
  return {
    name,
    type,
    kind,
    numeric: kind === "number",
    filter: !requested || requested === "auto" ? automaticFilter(kind) : requested,
    config,
  };
}

export function resolveDatasetSchema(
  columns: ColumnInfo[],
  columnConfig: Record<string, ColumnConfig> = {},
): DatasetSchema {
  const lowerNames = columns.map((column) => column.name.toLowerCase());
  if (new Set(lowerNames).size !== lowerNames.length) {
    throw new Error("Dataset column names must be unique without letter case.");
  }
  const reserved = columns.find((column) => column.name.toLowerCase().startsWith("_cofold_"));
  if (reserved) throw new Error(`Dataset uses reserved column name: ${reserved.name}`);

  const configured = columns.map((column) => {
    const config = columnConfig[column.name];
    return config ? describeColumn(column.name, column.type, config) : column;
  });
  const required = Object.fromEntries(
    Object.entries(REQUIRED_CANDIDATES).map(([key, candidates]) => [
      key,
      findColumn(configured, candidates),
    ]),
  ) as Partial<FieldMap>;

  const missing = Object.entries(required)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(
      `Dataset is missing required identity fields: ${missing.join(", ")}. ` +
        "Expected model_id, system_id, and method_id. Legacy ligand_id is accepted as system_id.",
    );
  }

  const optional = Object.fromEntries(
    Object.entries(OPTIONAL_CANDIDATES).map(([key, candidates]) => [
      key,
      findColumn(configured, candidates),
    ]),
  ) as Partial<FieldMap>;

  const identityFields = new Set([
    required.modelId,
    required.systemId,
    required.method,
    optional.seed,
    optional.sample,
  ]);
  const numericColumns = configured
    .filter((column) => column.numeric && !identityFields.has(column.name))
    .map((column) => column.name);
  const filterableColumns = configured
    .filter(
      (column) =>
        column.filter !== "none" &&
        ![required.modelId, required.systemId, required.method].includes(column.name),
    )
    .map((column) => column.name);

  return {
    columns: configured,
    fields: {
      modelId: required.modelId!,
      systemId: required.systemId!,
      method: required.method!,
      ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value)),
    },
    numericColumns,
    filterableColumns,
  };
}
