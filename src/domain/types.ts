export type Scalar = string | number | boolean | null;

export type ColumnKind = "number" | "boolean" | "time" | "string" | "unsupported";
export type FilterKind = "auto" | "range" | "category" | "boolean" | "time" | "search" | "none";

export interface ColumnConfig {
  label?: string;
  description?: string;
  unit?: string;
  filter?: FilterKind;
  direction?: "higher" | "lower" | "neutral";
  semantic_type?: string;
}

export interface ColumnInfo {
  name: string;
  type: string;
  kind: ColumnKind;
  numeric: boolean;
  filter: FilterKind;
  config?: ColumnConfig;
}

export interface FieldMap {
  modelId: string;
  systemId: string;
  method: string;
  seed?: string;
  sample?: string;
  confidence?: string;
}

export interface DatasetSchema {
  columns: ColumnInfo[];
  fields: FieldMap;
  numericColumns: string[];
  filterableColumns: string[];
}

export interface RangeFilter {
  field: string;
  kind: "range";
  min: number | null;
  max: number | null;
}

export interface CategoryFilter {
  field: string;
  kind: "category";
  values: string[];
  includeNull: boolean;
}

export interface BooleanFilter {
  field: string;
  kind: "boolean";
  values: boolean[];
  includeNull: boolean;
}

export interface TimeFilter {
  field: string;
  kind: "time";
  min: string | null;
  max: string | null;
}

export interface SearchFilter {
  field: string;
  kind: "search";
  query: string;
}

export type ColumnFilter =
  | RangeFilter
  | CategoryFilter
  | BooleanFilter
  | TimeFilter
  | SearchFilter;

export interface FilterState {
  methods: string[];
  systemSearch: string;
  columns: ColumnFilter[];
}

export interface ColumnProfile {
  field: string;
  filter: Exclude<FilterKind, "auto" | "none">;
  nullCount: number;
  distinctCount: number;
  min: number | string | null;
  max: number | string | null;
  values: string[];
}

export interface ModelRow {
  modelId: string;
  systemId: string;
  method: string;
  seed: number | string | null;
  sample: number | string | null;
  x: number | null;
  y: number | null;
}

export interface PlotPoint {
  modelId: string;
  systemId: string;
  method: string;
  x: number;
  y: number;
}

export interface DistributionPoint {
  modelId: string;
  method: string;
  value: number;
}

export interface SystemSummary {
  systemId: string;
  count: number;
  meanX: number | null;
}

export interface DashboardResult {
  filteredCount: number;
  totalCount: number;
  plotPoints: PlotPoint[];
  distributionPoints: DistributionPoint[];
  systems: SystemSummary[];
  elapsedMs: number;
}

export interface TableResult {
  rows: ModelRow[];
  elapsedMs: number;
}

export interface CohortResult {
  systemId: string;
  resolvedCount: number;
  eligibleCount: number;
  detailRows: ModelRow[];
  detailLimit: number;
  elapsedMs: number;
}

export interface ExperimentArtifact {
  uri: string;
  rows: number;
  bytes: number;
  sha256: string;
}

export interface ExperimentManifest {
  schema_version: "1.0.0";
  experiment_id: string;
  revision: string;
  title: string;
  description?: string;
  models: ExperimentArtifact;
  structures: ExperimentArtifact;
  coordinate_units: "angstrom";
  column_config?: Record<string, ColumnConfig>;
  provenance: {
    source_uri?: string;
    source_revision?: string;
    license: string;
    citation?: string;
    created?: string;
    preparation_tool?: string;
    preparation_version?: string;
  };
}

export type ExperimentAsset =
  | { kind: "url"; url: string }
  | { kind: "file"; file: File };

export interface ExperimentPackage {
  kind: "remote" | "local";
  manifest: ExperimentManifest;
  manifestLabel: string;
  models: ExperimentAsset;
  structures: ExperimentAsset;
  resolveStructureUri: (uri: string) => string;
  dispose: () => void;
}

export interface StructureRecord {
  modelId: string;
  storageKind: "object" | "trajectory_frame" | "byte_range";
  coordinateUnits: string;
  structureUri: string | null;
  structureFormat: "mmcif" | "bcif" | "pdb" | null;
  topologyUri: string | null;
  topologyFormat: "mmcif" | "bcif" | "pdb" | null;
  coordinatesUri: string | null;
  coordinatesFormat: "dcd" | "xtc" | null;
  frameIndex: number | null;
  byteOffset: number | null;
  byteLength: number | null;
}

export type ResolvedStructure =
  | {
      key: string;
      modelId: string;
      storageKind: "object";
      structureUrl: string;
      structureFormat: "mmcif" | "bcif" | "pdb";
    }
  | {
      key: string;
      modelId: string;
      storageKind: "trajectory_frame";
      topologyUrl: string;
      topologyFormat: "mmcif" | "bcif" | "pdb";
      coordinatesUrl: string;
      coordinatesFormat: "dcd" | "xtc";
      frameIndex: number;
    }
  | {
      key: string;
      modelId: string;
      storageKind: "byte_range";
      message: string;
    };

export interface SourceInfo {
  kind: "remote" | "local" | "demo";
  label: string;
  duckdbVersion: string;
  schema: DatasetSchema;
  totalCount: number;
  methods: string[];
  hasStructureIndex: boolean;
  experiment?: {
    id: string;
    revision: string;
    title: string;
  };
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
