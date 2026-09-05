import type { ColumnFilter, DatasetSchema, FilterState } from "../domain/types";

export function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function quoteString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function containsPattern(value: string): string {
  const escaped = value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
  return `${quoteString(`%${escaped}%`)} ESCAPE '\\'`;
}

export function assertDiscoveredField(schema: DatasetSchema, field: string): string {
  if (!schema.columns.some((column) => column.name === field)) {
    throw new Error(`Unknown dataset field: ${field}`);
  }
  return quoteIdentifier(field);
}

function buildColumnClause(schema: DatasetSchema, filter: ColumnFilter): string | null {
  const field = assertDiscoveredField(schema, filter.field);
  if (filter.kind === "range") {
    const bounds: string[] = [];
    if (filter.min !== null) bounds.push(`CAST(${field} AS DOUBLE) >= ${filter.min}`);
    if (filter.max !== null) bounds.push(`CAST(${field} AS DOUBLE) <= ${filter.max}`);
    return bounds.length > 0 ? bounds.join(" AND ") : null;
  }
  if (filter.kind === "search") {
    return filter.query.trim()
      ? `CAST(${field} AS VARCHAR) ILIKE ${containsPattern(filter.query.trim())}`
      : null;
  }
  if (filter.kind === "time") {
    const bounds: string[] = [];
    if (filter.min) {
      bounds.push(`CAST(${field} AS TIMESTAMP) >= CAST(${quoteString(filter.min)} AS TIMESTAMP)`);
    }
    if (filter.max) {
      bounds.push(`CAST(${field} AS TIMESTAMP) <= CAST(${quoteString(filter.max)} AS TIMESTAMP)`);
    }
    return bounds.length > 0 ? bounds.join(" AND ") : null;
  }

  const selected =
    filter.kind === "boolean"
      ? filter.values.map((value) => (value ? "TRUE" : "FALSE"))
      : filter.values.map(quoteString);
  const valueClause =
    selected.length === 0
      ? null
      : filter.kind === "boolean"
        ? `${field} IN (${selected.join(", ")})`
        : `CAST(${field} AS VARCHAR) IN (${selected.join(", ")})`;
  if (filter.includeNull && valueClause) return `(${valueClause} OR ${field} IS NULL)`;
  if (filter.includeNull) return `${field} IS NULL`;
  return valueClause;
}

export function buildWhere(
  schema: DatasetSchema,
  filters: FilterState,
  options: { includeSystemSearch?: boolean; systemId?: string } = {},
): string {
  const clauses: string[] = [];
  const fields = schema.fields;

  if (filters.methods.length > 0) {
    clauses.push(
      `${quoteIdentifier(fields.method)} IN (${filters.methods.map(quoteString).join(", ")})`,
    );
  } else {
    clauses.push("FALSE");
  }

  if (options.includeSystemSearch !== false && filters.systemSearch.trim()) {
    clauses.push(
      `CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) ILIKE ${containsPattern(filters.systemSearch.trim())}`,
    );
  }

  for (const filter of filters.columns) {
    const clause = buildColumnClause(schema, filter);
    if (clause) clauses.push(`(${clause})`);
  }

  if (options.systemId !== undefined) {
    clauses.push(
      `CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) = ${quoteString(options.systemId)}`,
    );
  }

  return clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
}

export function optionalAlias(field: string | undefined, alias: string): string {
  return field
    ? `${quoteIdentifier(field)} AS ${quoteIdentifier(alias)}`
    : `NULL AS ${quoteIdentifier(alias)}`;
}
