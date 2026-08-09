import type { DatasetSchema, FilterState } from "../domain/types";

export function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

export function quoteString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function assertDiscoveredField(schema: DatasetSchema, field: string): string {
  if (!schema.columns.some((column) => column.name === field)) {
    throw new Error(`Unknown dataset field: ${field}`);
  }
  return quoteIdentifier(field);
}

export function buildWhere(
  schema: DatasetSchema,
  filters: FilterState,
  options: { includeLigandSearch?: boolean; ligandId?: string } = {},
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

  if (filters.minConfidence !== null && fields.confidence) {
    clauses.push(
      `${quoteIdentifier(fields.confidence)} >= ${Number(filters.minConfidence).toString()}`,
    );
  }

  if (options.includeLigandSearch !== false && filters.ligandSearch.trim()) {
    const term = quoteString(`%${filters.ligandSearch.trim()}%`);
    clauses.push(`CAST(${quoteIdentifier(fields.ligandId)} AS VARCHAR) ILIKE ${term}`);
  }

  if (options.ligandId !== undefined) {
    clauses.push(
      `CAST(${quoteIdentifier(fields.ligandId)} AS VARCHAR) = ${quoteString(options.ligandId)}`,
    );
  }

  return clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
}

export function optionalAlias(field: string | undefined, alias: string): string {
  return field
    ? `${quoteIdentifier(field)} AS ${quoteIdentifier(alias)}`
    : `NULL AS ${quoteIdentifier(alias)}`;
}
