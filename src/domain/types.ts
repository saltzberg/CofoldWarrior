export type Scalar = string | number | boolean | null;

export interface ColumnInfo {
  name: string;
  type: string;
  numeric: boolean;
}

export interface FieldMap {
  modelId: string;
  ligandId: string;
  method: string;
  seed?: string;
  sample?: string;
  structureArchive?: string;
  structureMember?: string;
  confidence?: string;
}

export interface DatasetSchema {
  columns: ColumnInfo[];
  fields: FieldMap;
  numericColumns: string[];
}

export interface FilterState {
  methods: string[];
  minConfidence: number | null;
  ligandSearch: string;
}

export interface ModelRow {
  modelId: string;
  ligandId: string;
  method: string;
  seed: number | string | null;
  sample: number | string | null;
  x: number | null;
  y: number | null;
  structureArchive: string | null;
  structureMember: string | null;
}

export interface PlotPoint {
  modelId: string;
  ligandId: string;
  method: string;
  x: number;
  y: number;
}

export interface DistributionPoint {
  modelId: string;
  method: string;
  value: number;
}

export interface LigandSummary {
  ligandId: string;
  count: number;
  meanX: number | null;
}

export interface DashboardResult {
  filteredCount: number;
  totalCount: number;
  plotPoints: PlotPoint[];
  distributionPoints: DistributionPoint[];
  ligands: LigandSummary[];
  elapsedMs: number;
}

export interface TableResult {
  rows: ModelRow[];
  elapsedMs: number;
}

export interface CohortResult {
  ligandId: string;
  resolvedCount: number;
  eligibleCount: number;
  detailRows: ModelRow[];
  detailLimit: number;
  elapsedMs: number;
}

export interface SourceInfo {
  kind: "remote" | "local" | "demo";
  label: string;
  duckdbVersion: string;
  schema: DatasetSchema;
  totalCount: number;
  methods: string[];
}

export interface QueryScope {
  filters: FilterState;
  xField: string;
  yField: string;
}

export interface DashboardQuery extends QueryScope {
  distributionField: string;
}

export interface TableQuery extends QueryScope {
  page: number;
  pageSize: number;
}
