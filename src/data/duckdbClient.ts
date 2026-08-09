import * as duckdb from "@duckdb/duckdb-wasm";
import duckdbEhWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js?url";
import duckdbEhWasm from "@duckdb/duckdb-wasm/dist/duckdb-eh.wasm?url";
import duckdbMvpWorker from "@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js?url";
import duckdbMvpWasm from "@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm?url";
import type {
  CohortResult,
  ColumnInfo,
  DashboardQuery,
  DashboardResult,
  DatasetSchema,
  DistributionPoint,
  FilterState,
  LigandSummary,
  ModelRow,
  PlotPoint,
  QueryScope,
  Scalar,
  SourceInfo,
  TableQuery,
  TableResult,
} from "../domain/types";
import { isNumericDuckDbType, resolveDatasetSchema } from "./schema";
import {
  assertDiscoveredField,
  buildWhere,
  optionalAlias,
  quoteIdentifier,
  quoteString,
} from "./sql";

export const REFERENCE_PARQUET_URL =
  "https://huggingface.co/datasets/dargason/structure184-five-method-cofolding/resolve/bb298599b1def36437d5aa1c6adcab6aabe27d84/data/models.parquet";

const BUNDLES: duckdb.DuckDBBundles = {
  mvp: {
    mainModule: duckdbMvpWasm,
    mainWorker: duckdbMvpWorker,
  },
  eh: {
    mainModule: duckdbEhWasm,
    mainWorker: duckdbEhWorker,
  },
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

function asLabelValue(value: Scalar): string | number | null {
  return typeof value === "string" || typeof value === "number" ? value : null;
}

function toModelRow(row: Record<string, Scalar>): ModelRow {
  return {
    modelId: asText(row.model_id),
    ligandId: asText(row.ligand_id),
    method: asText(row.method_id),
    seed: asLabelValue(row.seed),
    sample: asLabelValue(row.sample),
    x: asNumber(row.x),
    y: asNumber(row.y),
    structureArchive: row.structure_archive === null ? null : asText(row.structure_archive),
    structureMember: row.structure_member === null ? null : asText(row.structure_member),
  };
}

function buildDashboardCacheWhere(filters: FilterState): string {
  const clauses = [
    filters.methods.length > 0
      ? `method_id IN (${filters.methods.map(quoteString).join(", ")})`
      : "FALSE",
  ];
  if (filters.minConfidence !== null) {
    clauses.push(`confidence_value >= ${Number(filters.minConfidence).toString()}`);
  }
  if (filters.ligandSearch.trim()) {
    clauses.push(`ligand_id ILIKE ${quoteString(`%${filters.ligandSearch.trim()}%`)}`);
  }
  return `WHERE ${clauses.join(" AND ")}`;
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
  private dashboardCacheKey = "";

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
    const logger = new duckdb.ConsoleLogger(duckdb.LogLevel.WARNING);
    this.database = new duckdb.AsyncDuckDB(logger, worker);
    await this.database.instantiate(bundle.mainModule, bundle.pthreadWorker);
    this.connection = await this.database.connect();
    this.analyticsConnection = await this.database.connect();
    this.summaryConnection = await this.database.connect();
    this.tableConnection = await this.database.connect();
    this.cohortConnection = await this.database.connect();
    this.version = await this.database.getVersion();
  }

  private async replaceSource(sourceSql: string): Promise<SourceInfo> {
    await this.initialize();
    await this.cancelQueries();
    this.dashboardCacheKey = "";
    await this.connection!.query("DROP TABLE IF EXISTS dashboard_cache");
    // DuckDB reports a type mismatch when DROP VIEW targets a table (and vice
    // versa), even with IF EXISTS. Source swaps intentionally alternate between
    // a Parquet view and the generated demo table, so tolerate the wrong-kind
    // attempt and then remove the matching object.
    await this.connection!.query("DROP VIEW IF EXISTS models").catch(() => null);
    await this.connection!.query("DROP TABLE IF EXISTS models").catch(() => null);
    await this.connection!.query(sourceSql);

    const describe = rowsFromTable(await this.connection!.query("DESCRIBE models"));
    const columns: ColumnInfo[] = describe.map((row) => {
      const type = asText(row.column_type);
      return {
        name: asText(row.column_name),
        type,
        numeric: isNumericDuckDbType(type),
      };
    });
    this.schema = resolveDatasetSchema(columns);
    const sourceDetails = await this.getSourceDetails();
    return sourceDetails;
  }

  private async getSourceDetails(): Promise<SourceInfo> {
    if (!this.connection || !this.schema) throw new Error("No dataset is loaded.");
    const fields = this.schema.fields;
    const details = rowsFromTable(
      await this.connection.query(`
        SELECT
          count(*)::BIGINT AS total_count,
          count(DISTINCT ${quoteIdentifier(fields.ligandId)})::BIGINT AS ligand_count
        FROM models
      `),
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
    };
  }

  async loadRemote(url = REFERENCE_PARQUET_URL): Promise<SourceInfo> {
    await this.initialize();
    await this.database!.dropFile("models.parquet").catch(() => null);
    await this.database!.registerFileURL(
      "models.parquet",
      url,
      duckdb.DuckDBDataProtocol.HTTP,
      false,
    );
    const info = await this.replaceSource(
      "CREATE VIEW models AS SELECT * FROM read_parquet('models.parquet')",
    );
    return { ...info, kind: "remote", label: "Pinned reference dataset" };
  }

  async loadLocal(file: File): Promise<SourceInfo> {
    await this.initialize();
    await this.database!.dropFile("models.parquet").catch(() => null);
    await this.database!.registerFileHandle(
      "models.parquet",
      file,
      duckdb.DuckDBDataProtocol.BROWSER_FILEREADER,
      true,
    );
    const info = await this.replaceSource(
      "CREATE VIEW models AS SELECT * FROM read_parquet('models.parquet')",
    );
    return { ...info, kind: "local", label: file.name };
  }

  async loadDemo(): Promise<SourceInfo> {
    const info = await this.replaceSource(`
      CREATE TABLE models AS
      WITH generated AS (
        SELECT
          i,
          floor(i / 500)::INTEGER AS ligand_index,
          floor((i % 500) / 100)::INTEGER AS method_index,
          floor((i % 100) / 5)::INTEGER AS seed_index,
          (i % 5)::INTEGER AS sample_index
        FROM range(92000) AS rows(i)
      )
      SELECT
        printf('model-%06d', i) AS model_id,
        printf('LIG-%03d', ligand_index + 1) AS ligand_id,
        ['AlphaFold 3', 'Boltz-1', 'Chai-1', 'Protenix', 'RoseTTAFold-AA'][method_index + 1] AS method_id,
        seed_index AS seed_ordinal,
        sample_index,
        0.35 + 0.63 * abs(sin(i * 0.013 + method_index)) AS protein_ligand_iptm,
        0.4 + 8.6 * abs(sin(i * 0.007 + ligand_index * 0.17)) AS ligand_rmsd,
        printf('method-%d.tar.zst', method_index + 1) AS structure_archive,
        printf('structures/model-%06d.cif', i) AS structure_member
      FROM generated
    `);
    return { ...info, kind: "demo", label: "92K scale-matched demo" };
  }

  private async ensureDashboardCache(query: DashboardQuery): Promise<void> {
    if (!this.analyticsConnection || !this.schema) {
      throw new Error("No dataset is loaded.");
    }
    const key = [query.xField, query.yField, query.distributionField].join("\0");
    if (this.dashboardCacheKey === key) return;
    const fields = this.schema.fields;
    const x = assertDiscoveredField(this.schema, query.xField);
    const y = assertDiscoveredField(this.schema, query.yField);
    const distribution = assertDiscoveredField(
      this.schema,
      query.distributionField,
    );
    const confidence = fields.confidence
      ? `${quoteIdentifier(fields.confidence)}::DOUBLE`
      : "NULL::DOUBLE";
    await this.analyticsConnection.query(`
      CREATE OR REPLACE TABLE dashboard_cache AS
      SELECT
        CAST(${quoteIdentifier(fields.modelId)} AS VARCHAR) AS model_id,
        CAST(${quoteIdentifier(fields.ligandId)} AS VARCHAR) AS ligand_id,
        CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id,
        ${optionalAlias(fields.seed, "seed")},
        ${optionalAlias(fields.sample, "sample")},
        ${optionalAlias(fields.structureArchive, "structure_archive")},
        ${optionalAlias(fields.structureMember, "structure_member")},
        ${confidence} AS confidence_value,
        ${x}::DOUBLE AS x,
        ${y}::DOUBLE AS y,
        ${distribution}::DOUBLE AS metric_value
      FROM models
    `);
    this.dashboardCacheKey = key;
  }

  async queryDashboard(query: DashboardQuery): Promise<DashboardResult> {
    if (!this.analyticsConnection || !this.summaryConnection || !this.schema) {
      throw new Error("No dataset is loaded.");
    }
    const started = performance.now();
    await this.ensureDashboardCache(query);
    const where = buildDashboardCacheWhere(query.filters);
    const [pointsTable, ligandsTable] = await Promise.all([
      this.analyticsConnection.query(`
        SELECT
          model_id,
          ligand_id,
          method_id,
          x,
          y,
          metric_value
        FROM dashboard_cache ${where}
        AND ((x IS NOT NULL AND y IS NOT NULL) OR metric_value IS NOT NULL)
        LIMIT 100000
      `),
      this.summaryConnection.query(`
        SELECT
          ligand_id,
          count(*)::BIGINT AS row_count,
          avg(x) AS mean_x,
          sum(count(*)) OVER ()::BIGINT AS filtered_count
        FROM dashboard_cache ${where}
        GROUP BY ligand_id
        ORDER BY row_count DESC, ligand_id ASC
        LIMIT 500
      `),
    ]);

    const modelIds = pointsTable.getChild("model_id");
    const ligandIds = pointsTable.getChild("ligand_id");
    const methods = pointsTable.getChild("method_id");
    const xValues = pointsTable.getChild("x");
    const yValues = pointsTable.getChild("y");
    const metricValues = pointsTable.getChild("metric_value");
    if (!modelIds || !ligandIds || !methods || !xValues || !yValues || !metricValues) {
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
          ligandId: asText(normalizeScalar(ligandIds.get(index))),
          method,
          x: xValue,
          y: yValue,
        });
      }
      if (metricValue !== null) {
        distributionPoints.push({ modelId, method, value: metricValue });
      }
    }

    const ligandRows = rowsFromTable(ligandsTable);
    const ligands: LigandSummary[] = ligandRows.map((row) => ({
      ligandId: asText(row.ligand_id),
      count: asNumber(row.row_count) ?? 0,
      meanX: asNumber(row.mean_x),
    }));

    return {
      filteredCount: asNumber(ligandRows[0]?.filtered_count ?? null) ?? 0,
      totalCount: this.totalCount,
      plotPoints,
      distributionPoints,
      ligands,
      elapsedMs: performance.now() - started,
    };
  }

  async queryTable(query: TableQuery): Promise<TableResult> {
    if (!this.tableConnection || !this.schema) {
      throw new Error("No dataset is loaded.");
    }
    const started = performance.now();
    const schema = this.schema;
    const fields = schema.fields;
    const x = assertDiscoveredField(schema, query.xField);
    const y = assertDiscoveredField(schema, query.yField);
    const cacheMatches = this.dashboardCacheKey.startsWith(
      `${query.xField}\0${query.yField}\0`,
    );
    const where = cacheMatches
      ? buildDashboardCacheWhere(query.filters)
      : buildWhere(schema, query.filters);
    const offset = Math.max(0, query.page) * query.pageSize;
    const projection = cacheMatches
      ? `model_id, ligand_id, method_id, seed, sample, x, y, structure_archive, structure_member`
      : `
        CAST(${quoteIdentifier(fields.modelId)} AS VARCHAR) AS model_id,
        CAST(${quoteIdentifier(fields.ligandId)} AS VARCHAR) AS ligand_id,
        CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id,
        ${optionalAlias(fields.seed, "seed")},
        ${optionalAlias(fields.sample, "sample")},
        ${x}::DOUBLE AS x,
        ${y}::DOUBLE AS y,
        ${optionalAlias(fields.structureArchive, "structure_archive")},
        ${optionalAlias(fields.structureMember, "structure_member")}
      `;
    const source = cacheMatches ? "dashboard_cache" : "models";
    const orderX = cacheMatches ? "x" : x;
    const orderModel = cacheMatches ? "model_id" : quoteIdentifier(fields.modelId);
    const rowsTable = await this.tableConnection.query(`
      SELECT ${projection}
      FROM ${source} ${where}
      ORDER BY ${orderX} DESC NULLS LAST, ${orderModel} ASC
      LIMIT ${query.pageSize} OFFSET ${offset}
    `);

    return {
      rows: rowsFromTable(rowsTable).map(toModelRow),
      elapsedMs: performance.now() - started,
    };
  }

  async queryCohort(
    query: QueryScope,
    ligandId: string,
    detailLimit: number,
  ): Promise<CohortResult> {
    if (!this.cohortConnection || !this.schema) {
      throw new Error("No dataset is loaded.");
    }
    const started = performance.now();
    const schema = this.schema;
    const fields = schema.fields;
    const x = assertDiscoveredField(schema, query.xField);
    const y = assertDiscoveredField(schema, query.yField);
    const eligibleWhere = buildWhere(schema, query.filters, {
      includeLigandSearch: false,
      ligandId,
    });
    const ligandOnly = `WHERE CAST(${quoteIdentifier(fields.ligandId)} AS VARCHAR) = ${quoteString(
      ligandId,
    )}`;

    const [countsTable, rowsTable] = await Promise.all([
      this.cohortConnection.query(`
        SELECT
          (SELECT count(*)::BIGINT FROM models ${ligandOnly}) AS resolved_count,
          count(*)::BIGINT AS eligible_count
        FROM models ${eligibleWhere}
      `),
      this.cohortConnection.query(`
        SELECT
          CAST(${quoteIdentifier(fields.modelId)} AS VARCHAR) AS model_id,
          CAST(${quoteIdentifier(fields.ligandId)} AS VARCHAR) AS ligand_id,
          CAST(${quoteIdentifier(fields.method)} AS VARCHAR) AS method_id,
          ${optionalAlias(fields.seed, "seed")},
          ${optionalAlias(fields.sample, "sample")},
          ${x}::DOUBLE AS x,
          ${y}::DOUBLE AS y,
          ${optionalAlias(fields.structureArchive, "structure_archive")},
          ${optionalAlias(fields.structureMember, "structure_member")}
        FROM models ${eligibleWhere}
        ORDER BY ${x} DESC NULLS LAST, ${quoteIdentifier(fields.modelId)} ASC
        LIMIT ${Math.max(0, detailLimit)}
      `),
    ]);
    const counts = rowsFromTable(countsTable)[0];

    return {
      ligandId,
      resolvedCount: asNumber(counts.resolved_count) ?? 0,
      eligibleCount: asNumber(counts.eligible_count) ?? 0,
      detailRows: rowsFromTable(rowsTable).map(toModelRow),
      detailLimit,
      elapsedMs: performance.now() - started,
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
    await Promise.all([
      this.cancelDashboard(),
      this.cancelTable(),
      this.cancelCohort(),
    ]);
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
    this.dashboardCacheKey = "";
  }
}
