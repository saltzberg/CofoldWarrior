import * as duckdb from "@duckdb/duckdb-wasm";
import duckdbEhWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import duckdbEhWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import duckdbMvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import duckdbMvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import type {
  CohortResult,
  ColumnInfo,
  ColumnProfile,
  DashboardQuery,
  DashboardResult,
  DatasetSchema,
  DistributionPoint,
  ExperimentAsset,
  ExperimentPackage,
  ModelRow,
  PlotPoint,
  QueryScope,
  Scalar,
  SourceInfo,
  StructureRecord,
  SystemSummary,
  TableQuery,
  TableResult,
} from "../domain/types";
import { describeColumn, resolveDatasetSchema } from "./schema";
import {
  assertDiscoveredField,
  buildWhere,
  optionalAlias,
  quoteIdentifier,
  quoteString,
} from "./sql";

const BUNDLES: duckdb.DuckDBBundles = {
  mvp: { mainModule: duckdbMvpWasm, mainWorker: duckdbMvpWorker },
  eh: { mainModule: duckdbEhWasm, mainWorker: duckdbEhWorker },
};

function normalizeScalar(value: unknown): Scalar {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") {
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) ? numeric : value.toString();
  }
  if (typeof value === "number" || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

interface ArrowLikeTable {
  schema: { fields: Array<{ name: string }> };
  numRows: number;
  getChild(name: string): { get(index: number): unknown } | null;
}

function rowsFromTable(table: ArrowLikeTable): Record<string, Scalar>[] {
  const names = table.schema.fields.map((field) => field.name);
  const columns = new Map(names.map((name) => [name, table.getChild(name)]));
  return Array.from({ length: table.numRows }, (_, rowIndex) =>
    Object.fromEntries(
      names.map((name) => [name, normalizeScalar(columns.get(name)?.get(rowIndex))]),
    ),
  );
}

function asNumber(value: Scalar): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asText(value: Scalar): string {
  return value === null ? "" : String(value);
}

function asNullableText(value: Scalar): string | null {
  return value === null ? null : String(value);
}

function asLabelValue(value: Scalar): string | number | null {
  return typeof value === "string" || typeof value === "number" ? value : null;
}

function toModelRow(row: Record<string, Scalar>): ModelRow {
  return {
    modelId: asText(row.model_id),
    systemId: asText(row.system_id),
    method: asText(row.method_id),
    seed: asLabelValue(row.seed),
    sample: asLabelValue(row.sample),
    x: asNumber(row.x),
    y: asNumber(row.y),
  };
}

function requiredColumns(columns: ColumnInfo[], names: string[], label: string): void {
  const available = new Set(columns.map((column) => column.name.toLowerCase()));
  const missing = names.filter((name) => !available.has(name));
  if (missing.length > 0) throw new Error(`${label} is missing columns: ${missing.join(", ")}.`);
}

export class CofoldDatabase {
  private database: duckdb.AsyncDuckDB | null = null;
  private connection: duckdb.AsyncDuckDBConnection | null = null;
  private analyticsConnection: duckdb.AsyncDuckDBConnection | null = null;
  private summaryConnection: duckdb.AsyncDuckDBConnection | null = null;
  private tableConnection: duckdb.AsyncDuckDBConnection | null = null;
  private cohortConnection: duckdb.AsyncDuckDBConnection | null = null;
  private schema: DatasetSchema | null = null;
  private version = "";
  private totalCount = 0;
  private hasStructureIndex = false;
  private profiles = new Map<string, ColumnProfile>();

  private async initialize(): Promise<void> {
    if (
      this.database &&
      this.connection &&
      this.analyticsConnection &&
      this.summaryConnection &&
      this.tableConnection &&
      this.cohortConnection
    ) {
      return;
    }
    const bundle = await duckdb.selectBundle(BUNDLES);
    if (!bundle.mainWorker) throw new Error("No compatible DuckDB worker bundle was found.");
    const worker = new Worker(bundle.mainWorker);
    this.database = new duckdb.AsyncDuckDB(
      new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING),
      worker,
    );
    await this.database.instantiate(bundle.mainModule, bundle.pthreadWorker);
    this.connection = await this.database.connect();
    this.analyticsConnection = await this.database.connect();
    this.summaryConnection = await this.database.connect();
    this.tableConnection = await this.database.connect();
    this.cohortConnection = await this.database.connect();
    this.version = await this.database.getVersion();
  }

  private async dropRelation(name: string): Promise<void> {
    await this.connection!.query(`DROP VIEW IF EXISTS ${name}`).catch(() => null);
    await this.connection!.query(`DROP TABLE IF EXISTS ${name}`).catch(() => null);
  }

  private async replaceSource(
    modelsSql: string,
    options: {
      structuresSql?: string;
      columnConfig?: ExperimentPackage["manifest"]["column_config"];
    } = {},
  ): Promise<SourceInfo> {
    await this.initialize();
    await this.cancelQueries();
    this.profiles.clear();
    await this.dropRelation("models");
    await this.dropRelation("structures");
    await this.connection!.query(modelsSql);
    if (options.structuresSql) await this.connection!.query(options.structuresSql);

    const describe = rowsFromTable(await this.connection!.query("DESCRIBE models"));
    const columns = describe.map((row) =>
      describeColumn(asText(row.column_name), asText(row.column_type)),
    );
    this.schema = resolveDatasetSchema(columns, options.columnConfig);
    this.hasStructureIndex = Boolean(options.structuresSql);
    await this.validateModelIdentity();
    return this.getSourceDetails();
  }

  private async validateModelIdentity(): Promise<void> {
    if (!this.connection || !this.schema) throw new Error("No dataset is loaded.");
    const fields = this.schema.fields;
    const model = quoteIdentifier(fields.modelId);
    const system = quoteIdentifier(fields.systemId);
    const method = quoteIdentifier(fields.method);
    const row = rowsFromTable(
      await this.connection.query(`
        SELECT
          count(*)::BIGINT AS row_count,
          count(DISTINCT CAST(${model} AS VARCHAR))::BIGINT AS model_count,
          count(*) FILTER (
            WHERE ${model} IS NULL OR trim(CAST(${model} AS VARCHAR)) = ''
          )::BIGINT AS bad_model,
          count(*) FILTER (
            WHERE ${system} IS NULL OR trim(CAST(${system} AS VARCHAR)) = ''
          )::BIGINT AS bad_system,
          count(*) FILTER (
            WHERE ${method} IS NULL OR trim(CAST(${method} AS VARCHAR)) = ''
          )::BIGINT AS bad_method
        FROM models
      `),
    )[0];
    const count = asNumber(row.row_count) ?? 0;
    if ((asNumber(row.bad_model) ?? 0) > 0) throw new Error("model_id contains null or empty values.");
    if ((asNumber(row.bad_system) ?? 0) > 0) throw new Error("system_id contains null or empty values.");
    if ((asNumber(row.bad_method) ?? 0) > 0) throw new Error("method_id contains null or empty values.");
    if ((asNumber(row.model_count) ?? 0) !== count) throw new Error("model_id values are not unique.");
  }

  private async getSourceDetails(): Promise<SourceInfo> {
    if (!this.connection || !this.schema) throw new Error("No dataset is loaded.");
    const fields = this.schema.fields;
    const details = rowsFromTable(
      await this.connection.query("SELECT count(*)::BIGINT AS total_count FROM models"),
    )[0];
    const methods = rowsFromTable(
      await this.connection.query(`
        SELECT DISTINCT CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id
        FROM models
        ORDER BY method_id
      `),
    ).map((row) => asText(row.method_id));
    this.totalCount = asNumber(details.total_count) ?? 0;
    return {
      kind: "demo",
      label: "Dataset",
      duckdbVersion: this.version,
      schema: this.schema,
      totalCount: this.totalCount,
      methods,
      hasStructureIndex: this.hasStructureIndex,
    };
  }

  private async registerAsset(name: string, asset: ExperimentAsset): Promise<void> {
    await this.database!.dropFile(name).catch(() => null);
    if (asset.kind === "url") {
      await this.database!.registerFileURL(name, asset.url, duckdb.DuckDBDataProtocol.HTTP, false);
    } else {
      await this.database!.registerFileHandle(
        name,
        asset.file,
        duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
        true,
      );
    }
  }

  async loadExperiment(experiment: ExperimentPackage): Promise<SourceInfo> {
    await this.initialize();
    await this.registerAsset("models.parquet", experiment.models);
    await this.registerAsset("structures.parquet", experiment.structures);
    const info = await this.replaceSource(
      "CREATE VIEW models AS SELECT * FROM read_parquet('models.parquet')",
      {
        structuresSql:
          "CREATE VIEW structures AS SELECT * FROM read_parquet('structures.parquet')",
        columnConfig: experiment.manifest.column_config,
      },
    );
    if (
      this.schema?.fields.modelId !== "model_id" ||
      this.schema.fields.systemId !== "system_id" ||
      this.schema.fields.method !== "method_id"
    ) {
      throw new Error(
        "A v1 package requires exact model_id, system_id, and method_id columns.",
      );
    }
    await this.validateStructureIndex(experiment);
    return {
      ...info,
      kind: experiment.kind,
      label: experiment.manifest.title,
      experiment: {
        id: experiment.manifest.experiment_id,
        revision: experiment.manifest.revision,
        title: experiment.manifest.title,
      },
    };
  }

  private async validateStructureIndex(experiment: ExperimentPackage): Promise<void> {
    if (!this.connection) throw new Error("No dataset is loaded.");
    const describe = rowsFromTable(await this.connection.query("DESCRIBE structures"));
    const columns = describe.map((row) =>
      describeColumn(asText(row.column_name), asText(row.column_type)),
    );
    requiredColumns(
      columns,
      [
        "model_id",
        "storage_kind",
        "coordinate_units",
        "structure_uri",
        "structure_format",
        "structure_sha256",
        "structure_bytes",
        "topology_uri",
        "topology_format",
        "topology_sha256",
        "coordinates_uri",
        "coordinates_format",
        "coordinates_sha256",
        "frame_index",
        "byte_offset",
        "byte_length",
        "record_codec",
      ],
      "structures.parquet",
    );
    const validation = rowsFromTable(
      await this.connection.query(`
        SELECT
          (SELECT count(*)::BIGINT FROM models) AS model_rows,
          (SELECT count(*)::BIGINT FROM structures) AS structure_rows,
          (SELECT count(DISTINCT CAST(model_id AS VARCHAR))::BIGINT FROM structures) AS unique_structures,
          (SELECT count(*)::BIGINT FROM models m LEFT JOIN structures s USING (model_id)
            WHERE s.model_id IS NULL) AS missing_structures,
          (SELECT count(*)::BIGINT FROM structures s LEFT JOIN models m USING (model_id)
            WHERE m.model_id IS NULL) AS orphan_structures,
          (SELECT count(*)::BIGINT FROM structures WHERE
            model_id IS NULL OR trim(CAST(model_id AS VARCHAR)) = '' OR
            coordinate_units IS NULL OR coordinate_units <> 'angstrom' OR
            storage_kind IS NULL OR storage_kind NOT IN ('object', 'trajectory_frame', 'byte_range') OR
            (storage_kind = 'object' AND (
              structure_uri IS NULL OR structure_format IS NULL OR
              structure_format NOT IN ('mmcif', 'bcif', 'pdb') OR
              structure_sha256 IS NULL OR structure_bytes IS NULL OR structure_bytes <= 0
            )) OR
            (storage_kind = 'trajectory_frame' AND (
              topology_uri IS NULL OR topology_format IS NULL OR
              topology_format NOT IN ('mmcif', 'bcif', 'pdb') OR topology_sha256 IS NULL OR
              coordinates_uri IS NULL OR coordinates_format IS NULL OR
              coordinates_format NOT IN ('dcd', 'xtc') OR coordinates_sha256 IS NULL OR
              frame_index IS NULL OR frame_index < 0
            )) OR
            (storage_kind = 'byte_range' AND (
              structure_uri IS NULL OR byte_offset IS NULL OR byte_offset < 0 OR
              byte_length IS NULL OR byte_length <= 0 OR record_codec IS NULL OR
              structure_format IS NULL OR structure_sha256 IS NULL
            ))
          ) AS invalid_records
      `),
    )[0];
    const modelRows = asNumber(validation.model_rows) ?? 0;
    const structureRows = asNumber(validation.structure_rows) ?? 0;
    if (modelRows !== experiment.manifest.models.rows) {
      throw new Error("models row count differs from manifest.");
    }
    if (structureRows !== experiment.manifest.structures.rows) {
      throw new Error("structures row count differs from manifest.");
    }
    if ((asNumber(validation.unique_structures) ?? 0) !== structureRows) {
      throw new Error("structures.model_id values are not unique.");
    }
    if ((asNumber(validation.missing_structures) ?? 0) > 0) {
      throw new Error("Some models have no structure record.");
    }
    if ((asNumber(validation.orphan_structures) ?? 0) > 0) {
      throw new Error("Some structure records have no model row.");
    }
    if ((asNumber(validation.invalid_records) ?? 0) > 0) {
      throw new Error("structures.parquet contains invalid records.");
    }
  }

  async loadDemo(): Promise<SourceInfo> {
    const info = await this.replaceSource(`
      CREATE TABLE models AS
      WITH generated AS (
        SELECT
          i,
          floor(i / 500)::INTEGER AS system_index,
          floor((i % 500) / 100)::INTEGER AS method_index,
          floor((i % 100) / 5)::INTEGER AS seed_index,
          (i % 5)::INTEGER AS sample_index
        FROM range(92000) AS rows(i)
      )
      SELECT
        printf('model-%06d', i) AS model_id,
        printf('SYSTEM-%03d', system_index + 1) AS system_id,
        ['Method A', 'Method B', 'Method C', 'Method D', 'Method E'][method_index + 1] AS method_id,
        seed_index AS seed,
        sample_index,
        0.35 + 0.63 * abs(sin(i * 0.013 + method_index)) AS confidence,
        0.4 + 8.6 * abs(sin(i * 0.007 + system_index * 0.17)) AS ligand_rmsd,
        (i % 7 = 0) AS passed_qc,
        ['screen', 'follow-up', 'control'][(i % 3) + 1] AS experiment_stage
      FROM generated
    `);
    return { ...info, kind: "demo", label: "92K generic metadata demo" };
  }

  async profileColumn(field: string): Promise<ColumnProfile> {
    if (!this.connection || !this.schema) throw new Error("No dataset is loaded.");
    const cached = this.profiles.get(field);
    if (cached) return cached;
    const column = this.schema.columns.find((candidate) => candidate.name === field);
    if (!column) throw new Error(`Unknown dataset field: ${field}`);
    if (column.filter === "none" || column.kind === "unsupported") {
      throw new Error(`${field} does not support automatic filtering.`);
    }
    const identifier = quoteIdentifier(field);
    const minimum =
      column.kind === "number"
        ? `min(CAST(${identifier} AS DOUBLE)) FILTER (WHERE isfinite(CAST(${identifier} AS DOUBLE)))`
        : column.kind === "time"
          ? `min(${identifier})`
          : "NULL";
    const maximum =
      column.kind === "number"
        ? `max(CAST(${identifier} AS DOUBLE)) FILTER (WHERE isfinite(CAST(${identifier} AS DOUBLE)))`
        : column.kind === "time"
          ? `max(${identifier})`
          : "NULL";
    const aggregate = rowsFromTable(
      await this.connection.query(`
        SELECT
          (count(*) - count(${identifier}))::BIGINT AS null_count,
          count(DISTINCT ${identifier})::BIGINT AS distinct_count,
          ${minimum} AS min_value,
          ${maximum} AS max_value
        FROM models
      `),
    )[0];
    const distinctCount = asNumber(aggregate.distinct_count) ?? 0;
    const inferred =
      column.filter === "auto"
        ? distinctCount <= 256
          ? "category"
          : "search"
        : column.filter;
    const filter = inferred as ColumnProfile["filter"];
    let values: string[] = [];
    if (filter === "category" || filter === "boolean") {
      values = rowsFromTable(
        await this.connection.query(`
          SELECT DISTINCT CAST(${identifier} AS VARCHAR) AS value
          FROM models
          WHERE ${identifier} IS NOT NULL
          ORDER BY value
          LIMIT 256
        `),
      ).map((row) => asText(row.value));
    }
    const profile: ColumnProfile = {
      field,
      filter,
      nullCount: asNumber(aggregate.null_count) ?? 0,
      distinctCount,
      min: normalizeScalar(aggregate.min_value) as number | string | null,
      max: normalizeScalar(aggregate.max_value) as number | string | null,
      values,
    };
    this.profiles.set(field, profile);
    return profile;
  }

  async queryDashboard(query: DashboardQuery): Promise<DashboardResult> {
    if (!this.analyticsConnection || !this.summaryConnection || !this.schema) {
      throw new Error("No dataset is loaded.");
    }
    const started = performance.now();
    const schema = this.schema;
    const fields = schema.fields;
    const x = assertDiscoveredField(schema, query.xField);
    const y = assertDiscoveredField(schema, query.yField);
    const distribution = assertDiscoveredField(schema, query.distributionField);
    const where = buildWhere(schema, query.filters);
    const [pointsTable, systemsTable] = await Promise.all([
      this.analyticsConnection.query(`
        SELECT
          CAST(${quoteIdentifier(fields.modelId)} AS VARCHAR) AS model_id,
          CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) AS system_id,
          CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id,
          ${x}::DOUBLE AS x,
          ${y}::DOUBLE AS y,
          ${distribution}::DOUBLE AS metric_value
        FROM models ${where}
        AND ((${x} IS NOT NULL AND ${y} IS NOT NULL) OR ${distribution} IS NOT NULL)
        LIMIT 100000
      `),
      this.summaryConnection.query(`
        SELECT
          CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) AS system_id,
          count(*)::BIGINT AS row_count,
          avg(${x}::DOUBLE) AS mean_x,
          sum(count(*)) OVER ()::BIGINT AS filtered_count
        FROM models ${where}
        GROUP BY ${quoteIdentifier(fields.systemId)}
        ORDER BY row_count DESC, system_id ASC
        LIMIT 500
      `),
    ]);

    const modelIds = pointsTable.getChild("model_id");
    const systemIds = pointsTable.getChild("system_id");
    const methods = pointsTable.getChild("method_id");
    const xValues = pointsTable.getChild("x");
    const yValues = pointsTable.getChild("y");
    const metricValues = pointsTable.getChild("metric_value");
    if (!modelIds || !systemIds || !methods || !xValues || !yValues || !metricValues) {
      throw new Error("Dashboard query returned an incomplete result.");
    }

    const plotPoints: PlotPoint[] = [];
    const distributionPoints: DistributionPoint[] = [];
    for (let index = 0; index < pointsTable.numRows; index += 1) {
      const modelId = asText(normalizeScalar(modelIds.get(index)));
      const method = asText(normalizeScalar(methods.get(index)));
      const xValue = asNumber(normalizeScalar(xValues.get(index)));
      const yValue = asNumber(normalizeScalar(yValues.get(index)));
      const metricValue = asNumber(normalizeScalar(metricValues.get(index)));
      if (xValue !== null && yValue !== null) {
        plotPoints.push({
          modelId,
          systemId: asText(normalizeScalar(systemIds.get(index))),
          method,
          x: xValue,
          y: yValue,
        });
      }
      if (metricValue !== null) distributionPoints.push({ modelId, method, value: metricValue });
    }

    const systemRows = rowsFromTable(systemsTable);
    const systems: SystemSummary[] = systemRows.map((row) => ({
      systemId: asText(row.system_id),
      count: asNumber(row.row_count) ?? 0,
      meanX: asNumber(row.mean_x),
    }));
    return {
      filteredCount: asNumber(systemRows[0]?.filtered_count ?? null) ?? 0,
      totalCount: this.totalCount,
      plotPoints,
      distributionPoints,
      systems,
      elapsedMs: performance.now() - started,
    };
  }

  async queryTable(query: TableQuery): Promise<TableResult> {
    if (!this.tableConnection || !this.schema) throw new Error("No dataset is loaded.");
    const started = performance.now();
    const schema = this.schema;
    const fields = schema.fields;
    const x = assertDiscoveredField(schema, query.xField);
    const y = assertDiscoveredField(schema, query.yField);
    const where = buildWhere(schema, query.filters);
    const offset = Math.max(0, query.page) * query.pageSize;
    const rowsTable = await this.tableConnection.query(`
      SELECT
        CAST(${quoteIdentifier(fields.modelId)} AS VARCHAR) AS model_id,
        CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) AS system_id,
        CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id,
        ${optionalAlias(fields.seed, "seed")},
        ${optionalAlias(fields.sample, "sample")},
        ${x}::DOUBLE AS x,
        ${y}::DOUBLE AS y
      FROM models ${where}
      ORDER BY ${x} DESC NULLS LAST, ${quoteIdentifier(fields.modelId)} ASC
      LIMIT ${query.pageSize} OFFSET ${offset}
    `);
    return { rows: rowsFromTable(rowsTable).map(toModelRow), elapsedMs: performance.now() - started };
  }

  async queryCohort(
    query: QueryScope,
    systemId: string,
    detailLimit: number,
  ): Promise<CohortResult> {
    if (!this.cohortConnection || !this.schema) throw new Error("No dataset is loaded.");
    const started = performance.now();
    const schema = this.schema;
    const fields = schema.fields;
    const x = assertDiscoveredField(schema, query.xField);
    const y = assertDiscoveredField(schema, query.yField);
    const eligibleWhere = buildWhere(schema, query.filters, {
      includeSystemSearch: false,
      systemId,
    });
    const systemOnly = `WHERE CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) = ${quoteString(systemId)}`;
    const [countsTable, rowsTable] = await Promise.all([
      this.cohortConnection.query(`
        SELECT
          (SELECT count(*)::BIGINT FROM models ${systemOnly}) AS resolved_count,
          count(*)::BIGINT AS eligible_count
        FROM models ${eligibleWhere}
      `),
      this.cohortConnection.query(`
        SELECT
          CAST(${quoteIdentifier(fields.modelId)} AS VARCHAR) AS model_id,
          CAST(${quoteIdentifier(fields.systemId)} AS VARCHAR) AS system_id,
          CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id,
          ${optionalAlias(fields.seed, "seed")},
          ${optionalAlias(fields.sample, "sample")},
          ${x}::DOUBLE AS x,
          ${y}::DOUBLE AS y
        FROM models ${eligibleWhere}
        ORDER BY ${x} DESC NULLS LAST, ${quoteIdentifier(fields.modelId)} ASC
        LIMIT ${Math.max(0, detailLimit)}
      `),
    ]);
    const counts = rowsFromTable(countsTable)[0];
    return {
      systemId,
      resolvedCount: asNumber(counts.resolved_count) ?? 0,
      eligibleCount: asNumber(counts.eligible_count) ?? 0,
      detailRows: rowsFromTable(rowsTable).map(toModelRow),
      detailLimit,
      elapsedMs: performance.now() - started,
    };
  }

  async queryStructure(modelId: string): Promise<StructureRecord | null> {
    if (!this.connection || !this.hasStructureIndex) return null;
    const rows = rowsFromTable(
      await this.connection.query(`
        SELECT
          CAST(model_id AS VARCHAR) AS model_id,
          CAST(storage_kind AS VARCHAR) AS storage_kind,
          CAST(coordinate_units AS VARCHAR) AS coordinate_units,
          CAST(structure_uri AS VARCHAR) AS structure_uri,
          CAST(structure_format AS VARCHAR) AS structure_format,
          CAST(topology_uri AS VARCHAR) AS topology_uri,
          CAST(topology_format AS VARCHAR) AS topology_format,
          CAST(coordinates_uri AS VARCHAR) AS coordinates_uri,
          CAST(coordinates_format AS VARCHAR) AS coordinates_format,
          frame_index::BIGINT AS frame_index,
          byte_offset::BIGINT AS byte_offset,
          byte_length::BIGINT AS byte_length
        FROM structures
        WHERE CAST(model_id AS VARCHAR) = ${quoteString(modelId)}
        LIMIT 2
      `),
    );
    if (rows.length === 0) return null;
    if (rows.length > 1) throw new Error(`Multiple structure records found for ${modelId}.`);
    const row = rows[0];
    return {
      modelId: asText(row.model_id),
      storageKind: asText(row.storage_kind) as StructureRecord["storageKind"],
      coordinateUnits: asText(row.coordinate_units),
      structureUri: asNullableText(row.structure_uri),
      structureFormat: asNullableText(row.structure_format) as StructureRecord["structureFormat"],
      topologyUri: asNullableText(row.topology_uri),
      topologyFormat: asNullableText(row.topology_format) as StructureRecord["topologyFormat"],
      coordinatesUri: asNullableText(row.coordinates_uri),
      coordinatesFormat: asNullableText(row.coordinates_format) as StructureRecord["coordinatesFormat"],
      frameIndex: asNumber(row.frame_index),
      byteOffset: asNumber(row.byte_offset),
      byteLength: asNumber(row.byte_length),
    };
  }

  async cancelDashboard(): Promise<void> {
    await Promise.all([
      this.analyticsConnection?.cancelSent().catch(() => false),
      this.summaryConnection?.cancelSent().catch(() => false),
    ]);
  }

  async cancelTable(): Promise<void> {
    await this.tableConnection?.cancelSent().catch(() => false);
  }

  async cancelCohort(): Promise<void> {
    await this.cohortConnection?.cancelSent().catch(() => false);
  }

  private async cancelQueries(): Promise<void> {
    await Promise.all([this.cancelDashboard(), this.cancelTable(), this.cancelCohort()]);
  }

  async dispose(): Promise<void> {
    await this.cancelQueries();
    await this.analyticsConnection?.close();
    await this.summaryConnection?.close();
    await this.tableConnection?.close();
    await this.cohortConnection?.close();
    await this.connection?.close();
    await this.database?.terminate();
    this.analyticsConnection = null;
    this.summaryConnection = null;
    this.tableConnection = null;
    this.cohortConnection = null;
    this.connection = null;
    this.database = null;
    this.schema = null;
    this.totalCount = 0;
    this.hasStructureIndex = false;
    this.profiles.clear();
  }
}
