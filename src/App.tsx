import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CohortPanel } from "./components/CohortPanel";
import { DynamicFilters } from "./components/DynamicFilters";
import {
  Histogram,
  type DistributionColor,
  type DistributionRepresentation,
} from "./components/Histogram";
import { ResetIcon, UploadIcon } from "./components/icons";
import { ModelTable } from "./components/ModelTable";
import {
  ScatterPlot,
  type ScatterColor,
  type ScatterRange,
  type ScatterRepresentation,
  type ScatterSize,
} from "./components/ScatterPlot";
import { CofoldDatabase } from "./data/duckdbClient";
import {
  openLocalExperiment,
  openRemoteExperiment,
  resolveStructure,
} from "./data/experiment";
import type {
  CohortResult,
  ColumnFilter,
  ColumnProfile,
  DashboardResult,
  ExperimentPackage,
  FilterState,
  ModelRow,
  ResolvedStructure,
  SourceInfo,
} from "./domain/types";
import { useDebouncedValue } from "./hooks/useDebouncedValue";

const PAGE_SIZE = 200;
const PXR_EXAMPLE_MANIFEST = `${import.meta.env.BASE_URL}examples/pxr-mini/cofold-experiment.json`;
const DIRECTORY_INPUT_PROPS = {
  webkitdirectory: "",
  directory: "",
} as unknown as React.InputHTMLAttributes<HTMLInputElement>;
const MolstarPanel = lazy(() =>
  import("./components/MolstarPanel").then((module) => ({ default: module.MolstarPanel })),
);
const EMPTY_FILTERS: FilterState = { methods: [], systemSearch: "", columns: [] };

interface InitialMetrics {
  x: string;
  y: string;
  distribution: string;
}

type MaximizedView = "scatter" | "viewer" | "table" | "detail" | null;
type DetailTab = "distribution" | "cohort";

function chooseMetricFields(source: SourceInfo): InitialMetrics {
  const numeric = source.schema.numericColumns;
  if (numeric.length === 0) throw new Error("The models table has no numeric fields to plot.");
  const x = source.schema.fields.confidence ?? numeric[0];
  const y =
    [
      "official_ost_bisyrmsd_a",
      "official_ost_lddt_pli",
      "alignment_rmsd_to_1nrl_a",
      "protein_strict_core_rmsd_to_truth_a",
      "ligand_centroid_distance_to_truth_a",
      "ligand_rmsd",
    ].find((candidate) => numeric.includes(candidate) && candidate !== x) ??
    numeric.find((field) => field !== x) ??
    x;
  const distribution = numeric.includes("ligand_centroid_distance_to_truth_a")
    ? "ligand_centroid_distance_to_truth_a"
    : y;
  return { x, y, distribution };
}

function compactError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function filterFromProfile(profile: ColumnProfile): ColumnFilter {
  if (profile.filter === "range") {
    return { field: profile.field, kind: "range", min: null, max: null };
  }
  if (profile.filter === "category") {
    return { field: profile.field, kind: "category", values: [], includeNull: false };
  }
  if (profile.filter === "boolean") {
    return { field: profile.field, kind: "boolean", values: [], includeNull: false };
  }
  if (profile.filter === "time") {
    return { field: profile.field, kind: "time", min: null, max: null };
  }
  return { field: profile.field, kind: "search", query: "" };
}

export default function App() {
  const databaseRef = useRef<CofoldDatabase | null>(null);
  if (!databaseRef.current) databaseRef.current = new CofoldDatabase();
  const database = databaseRef.current;
  const experimentRef = useRef<ExperimentPackage | null>(null);

  const [source, setSource] = useState<SourceInfo | null>(null);
  const [sourceLoading, setSourceLoading] = useState(true);
  const [sourceMessage, setSourceMessage] = useState("Loading PXR example");
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const debouncedFilters = useDebouncedValue(filters, 140);
  const [profiles, setProfiles] = useState<Record<string, ColumnProfile>>({});
  const [profileLoading, setProfileLoading] = useState<string | null>(null);
  const [xField, setXField] = useState("");
  const [yField, setYField] = useState("");
  const [distributionField, setDistributionField] = useState("");
  const [page, setPage] = useState(0);
  const [dashboard, setDashboard] = useState<DashboardResult | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [tableRows, setTableRows] = useState<ModelRow[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [selectedSystem, setSelectedSystem] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<ModelRow | null>(null);
  const [resolvedStructure, setResolvedStructure] = useState<ResolvedStructure | null>(null);
  const [structureLoading, setStructureLoading] = useState(false);
  const [structureError, setStructureError] = useState<string | null>(null);
  const [detailLimit, setDetailLimit] = useState(50);
  const [cohort, setCohort] = useState<CohortResult | null>(null);
  const [cohortLoading, setCohortLoading] = useState(false);
  const [detailTab, setDetailTab] = useState<DetailTab>("distribution");
  const [maximizedView, setMaximizedView] = useState<MaximizedView>(null);
  const [scatterRepresentation, setScatterRepresentation] =
    useState<ScatterRepresentation>("points");
  const [scatterColor, setScatterColor] = useState<ScatterColor>("method");
  const [scatterSize, setScatterSize] = useState<ScatterSize>("fixed");
  const [scatterRange, setScatterRange] = useState<ScatterRange>("full");
  const [distributionRepresentation, setDistributionRepresentation] =
    useState<DistributionRepresentation>("histogram");
  const [distributionColor, setDistributionColor] =
    useState<DistributionColor>("method");
  const dashboardRequest = useRef(0);
  const tableRequest = useRef(0);
  const cohortRequest = useRef(0);
  const structureRequest = useRef(0);

  const applySource = useCallback((next: SourceInfo, experiment: ExperimentPackage | null) => {
    const metrics = chooseMetricFields(next);
    const previous = experimentRef.current;
    experimentRef.current = experiment;
    if (previous && previous !== experiment) previous.dispose();
    setSource(next);
    setFilters({ ...EMPTY_FILTERS, methods: next.methods });
    setProfiles({});
    setXField(metrics.x);
    setYField(metrics.y);
    setDistributionField(metrics.distribution);
    setPage(0);
    setDashboard(null);
    setTableRows([]);
    setCohort(null);
    setSelectedSystem(null);
    setSelectedModel(null);
    setResolvedStructure(null);
    setStructureError(null);
    setError(null);
  }, []);

  const loadExperiment = useCallback(
    async (open: () => Promise<ExperimentPackage>, message: string) => {
      setSourceLoading(true);
      setSourceMessage(message);
      setError(null);
      let experiment: ExperimentPackage | null = null;
      try {
        experiment = await open();
        const next = await database.loadExperiment(experiment);
        applySource(next, experiment);
        setSourceMessage(experiment.manifest.title);
      } catch (loadError) {
        experiment?.dispose();
        setError(compactError(loadError));
        setSourceMessage("Open failed");
      } finally {
        setSourceLoading(false);
      }
    },
    [applySource, database],
  );

  const loadPxrExample = useCallback(
    () =>
      loadExperiment(
        () => openRemoteExperiment(PXR_EXAMPLE_MANIFEST),
        "Loading PXR example",
      ),
    [loadExperiment],
  );

  const loadDemo = useCallback(async () => {
    setSourceLoading(true);
    setSourceMessage("Building metadata demo");
    setError(null);
    try {
      applySource(await database.loadDemo(), null);
      setSourceMessage("Metadata demo");
    } catch (loadError) {
      setError(compactError(loadError));
    } finally {
      setSourceLoading(false);
    }
  }, [applySource, database]);

  useEffect(() => {
    void loadPxrExample();
    return () => {
      experimentRef.current?.dispose();
      void database.dispose();
    };
  }, [database, loadPxrExample]);

  const queryScope = useMemo(
    () => ({ filters: debouncedFilters, xField, yField }),
    [debouncedFilters, xField, yField],
  );
  const dashboardQuery = useMemo(
    () => ({ ...queryScope, distributionField }),
    [distributionField, queryScope],
  );
  const tableQuery = useMemo(
    () => ({ ...queryScope, page, pageSize: PAGE_SIZE }),
    [page, queryScope],
  );

  useEffect(() => {
    if (!source || !xField || !yField || !distributionField) return;
    const request = ++dashboardRequest.current;
    setDashboardLoading(true);
    void (async () => {
      try {
        await database.cancelDashboard();
        if (request !== dashboardRequest.current) return;
        const result = await database.queryDashboard(dashboardQuery);
        if (request === dashboardRequest.current) {
          setDashboard(result);
          setError(null);
        }
      } catch (queryError) {
        if (request === dashboardRequest.current) setError(compactError(queryError));
      } finally {
        if (request === dashboardRequest.current) setDashboardLoading(false);
      }
    })();
    return () => {
      if (request === dashboardRequest.current) dashboardRequest.current += 1;
      void database.cancelDashboard();
    };
  }, [dashboardQuery, database, source]);

  useEffect(() => {
    if (!source || !xField || !yField) return;
    const request = ++tableRequest.current;
    setTableLoading(true);
    void (async () => {
      try {
        await database.cancelTable();
        if (request !== tableRequest.current) return;
        const result = await database.queryTable(tableQuery);
        if (request === tableRequest.current) setTableRows(result.rows);
      } catch (queryError) {
        if (request === tableRequest.current) setError(compactError(queryError));
      } finally {
        if (request === tableRequest.current) setTableLoading(false);
      }
    })();
    return () => {
      if (request === tableRequest.current) tableRequest.current += 1;
      void database.cancelTable();
    };
  }, [database, source, tableQuery, xField, yField]);

  useEffect(() => {
    if (!source || !selectedSystem || !xField || !yField) {
      setCohort(null);
      void database.cancelCohort();
      return;
    }
    const request = ++cohortRequest.current;
    setCohortLoading(true);
    void (async () => {
      try {
        await database.cancelCohort();
        if (request !== cohortRequest.current) return;
        const result = await database.queryCohort(queryScope, selectedSystem, detailLimit);
        if (request === cohortRequest.current) setCohort(result);
      } catch (queryError) {
        if (request === cohortRequest.current) setError(compactError(queryError));
      } finally {
        if (request === cohortRequest.current) setCohortLoading(false);
      }
    })();
    return () => {
      if (request === cohortRequest.current) cohortRequest.current += 1;
      void database.cancelCohort();
    };
  }, [queryScope, database, detailLimit, selectedSystem, source, xField, yField]);

  useEffect(() => {
    const request = ++structureRequest.current;
    setResolvedStructure(null);
    setStructureError(null);
    if (!selectedModel) {
      setStructureLoading(false);
      return;
    }
    if (!source?.hasStructureIndex || !experimentRef.current) {
      setStructureLoading(false);
      setStructureError("This source has no structure index.");
      return;
    }
    setStructureLoading(true);
    void (async () => {
      try {
        const record = await database.queryStructure(selectedModel.modelId);
        if (request !== structureRequest.current) return;
        if (!record) throw new Error(`No structure found for ${selectedModel.modelId}.`);
        const experiment = experimentRef.current;
        if (!experiment) throw new Error("The experiment resolver is unavailable.");
        setResolvedStructure(resolveStructure(record, experiment.resolveStructureUri));
      } catch (loadError) {
        if (request === structureRequest.current) setStructureError(compactError(loadError));
      } finally {
        if (request === structureRequest.current) setStructureLoading(false);
      }
    })();
  }, [database, selectedModel, source]);

  function updateFilters(next: FilterState) {
    setFilters(next);
    setPage(0);
  }

  function resetFilters() {
    if (!source) return;
    setFilters({ ...EMPTY_FILTERS, methods: source.methods });
    setProfiles({});
    setPage(0);
  }

  async function addColumnFilter(field: string) {
    setProfileLoading(field);
    try {
      const profile = await database.profileColumn(field);
      setProfiles((current) => ({ ...current, [field]: profile }));
      setFilters((current) =>
        current.columns.some((filter) => filter.field === field)
          ? current
          : { ...current, columns: [...current.columns, filterFromProfile(profile)] },
      );
      setPage(0);
    } catch (profileError) {
      setError(compactError(profileError));
    } finally {
      setProfileLoading(null);
    }
  }

  function selectRow(row: ModelRow) {
    setSelectedModel(row);
    setSelectedSystem(row.systemId);
  }

  function selectPlotPoint(modelId: string, systemId: string) {
    const fromRows = [...tableRows, ...(cohort?.detailRows ?? [])].find(
      (row) => row.modelId === modelId,
    );
    const point = dashboard?.plotPoints.find((candidate) => candidate.modelId === modelId);
    setSelectedModel(
      fromRows ?? {
        modelId,
        systemId,
        method: point?.method ?? "",
        seed: null,
        sample: null,
        x: point?.x ?? null,
        y: point?.y ?? null,
      },
    );
    setSelectedSystem(systemId);
  }

  function toggleMaximized(view: Exclude<MaximizedView, null>) {
    setMaximizedView((current) => (current === view ? null : view));
  }

  if (!source) {
    return (
      <div className="boot-screen">
        <strong>Cofold Explorer</strong>
        <span>{sourceMessage}…</span>
        {!sourceLoading && (
          <div>
            <button onClick={() => void loadPxrExample()} type="button">Retry</button>
            <button onClick={() => void loadDemo()} type="button">Demo</button>
          </div>
        )}
        {error && <code>{error}</code>}
      </div>
    );
  }

  return (
    <div className="dw-app">
      <header className="dw-appbar">
        <strong>Cofold Explorer</strong>
        <span title={source.label}>{source.label}</span>
        <span>{(dashboard?.filteredCount ?? 0).toLocaleString()} / {source.totalCount.toLocaleString()}</span>
        <span>{dashboard?.systems.length ?? 0} systems</span>
        <span>{dashboard ? `${dashboard.elapsedMs.toFixed(0)} ms` : "—"}</span>
        {(dashboardLoading || tableLoading) && <i className="query-light" />}
        <div className="appbar-spacer" />
        <button disabled={sourceLoading} onClick={() => void loadPxrExample()} type="button">
          PXR example
        </button>
        <label className="appbar-button file-button">
          <UploadIcon />
          Folder
          <input
            disabled={sourceLoading}
            multiple
            onChange={(event) => {
              const files = event.target.files;
              if (files?.length) {
                void loadExperiment(() => openLocalExperiment(files), "Opening local package");
              }
              event.target.value = "";
            }}
            type="file"
            {...DIRECTORY_INPUT_PROPS}
          />
        </label>
        <button
          disabled={sourceLoading}
          onClick={() => {
            const url = window.prompt("Experiment manifest URL");
            if (url?.trim()) {
              void loadExperiment(() => openRemoteExperiment(url.trim()), "Opening remote package");
            }
          }}
          type="button"
        >
          URL
        </button>
        <button disabled={sourceLoading} onClick={() => void loadDemo()} type="button">Demo</button>
      </header>

      {error && (
        <div className="dw-error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError(null)} type="button">×</button>
        </div>
      )}

      <main className="dw-workspace">
        <aside className="filter-dock">
          <div className="dock-header">
            <strong>Filters</strong>
            <button onClick={resetFilters} title="Reset filters" type="button"><ResetIcon /></button>
          </div>
          <input
            aria-label="System filter"
            onChange={(event) => updateFilters({ ...filters, systemSearch: event.target.value })}
            placeholder="System"
            type="search"
            value={filters.systemSearch}
          />
          <div className="method-filter">
            {source.methods.map((method, index) => (
              <label key={method}>
                <input
                  checked={filters.methods.includes(method)}
                  onChange={() =>
                    updateFilters({
                      ...filters,
                      methods: filters.methods.includes(method)
                        ? filters.methods.filter((candidate) => candidate !== method)
                        : [...filters.methods, method],
                    })
                  }
                  type="checkbox"
                />
                <i style={{ "--method-index": index } as React.CSSProperties} />
                <span>{method}</span>
              </label>
            ))}
          </div>
          <DynamicFilters
            filters={filters}
            loadingField={profileLoading}
            onAdd={(field) => void addColumnFilter(field)}
            onChange={updateFilters}
            profiles={profiles}
            schema={source.schema}
          />
          <div className="ligand-header">
            <strong>Systems</strong>
            <span>{dashboard?.systems.length ?? 0}</span>
          </div>
          <div className="dense-ligand-list">
            {dashboard?.systems.map((system) => (
              <button
                className={selectedSystem === system.systemId ? "active" : undefined}
                key={system.systemId}
                onClick={() => {
                  setSelectedSystem(system.systemId);
                  setSelectedModel(null);
                  setDetailTab("cohort");
                }}
                type="button"
              >
                <span>{system.systemId}</span>
                <span>{system.count}</span>
                <span>{system.meanX?.toFixed(3) ?? "—"}</span>
              </button>
            ))}
          </div>
        </aside>

        <div className="view-grid">
          <section className={maximizedView === "scatter" ? "dw-view scatter-view maximized" : "dw-view scatter-view"}>
            <div className="dw-view-header">
              <strong>2D</strong>
              <label title="X axis"><b>X</b>
                <select onChange={(event) => { setXField(event.target.value); setPage(0); }} value={xField}>
                  {source.schema.numericColumns.map((field) => <option key={field} value={field}>{field}</option>)}
                </select>
              </label>
              <label title="Y axis"><b>Y</b>
                <select onChange={(event) => { setYField(event.target.value); setPage(0); }} value={yField}>
                  {source.schema.numericColumns.map((field) => <option key={field} value={field}>{field}</option>)}
                </select>
              </label>
              <select aria-label="2D representation" onChange={(event) => setScatterRepresentation(event.target.value as ScatterRepresentation)} title="Representation" value={scatterRepresentation}>
                <option value="points">points</option><option value="density">density</option>
              </select>
              <select aria-label="2D color" disabled={scatterRepresentation === "density"} onChange={(event) => setScatterColor(event.target.value as ScatterColor)} title="Color" value={scatterColor}>
                <option value="method">color: method</option><option value="system">color: system</option><option value="x">color: X</option><option value="y">color: Y</option><option value="single">color: fixed</option>
              </select>
              <select aria-label="2D marker size" disabled={scatterRepresentation === "density"} onChange={(event) => setScatterSize(event.target.value as ScatterSize)} title="Marker size" value={scatterSize}>
                <option value="fixed">size: fixed</option><option value="x">size: X</option><option value="y">size: Y</option>
              </select>
              <select aria-label="2D axis range" onChange={(event) => setScatterRange(event.target.value as ScatterRange)} title="Axis range" value={scatterRange}>
                <option value="full">range: full</option><option value="p99">range: p99</option>
              </select>
              <div className="view-spacer" />
              <button aria-label={maximizedView === "scatter" ? "Restore 2D view" : "Maximize 2D view"} onClick={() => toggleMaximized("scatter")} title={maximizedView === "scatter" ? "Restore" : "Maximize"} type="button">{maximizedView === "scatter" ? "▣" : "□"}</button>
            </div>
            <ScatterPlot colorMode={scatterColor} methods={source.methods} onSelect={selectPlotPoint} points={dashboard?.plotPoints ?? []} rangeMode={scatterRange} representation={scatterRepresentation} selectedModelId={selectedModel?.modelId ?? null} sizeMode={scatterSize} xLabel={xField} yLabel={yField} />
          </section>

          <Suspense fallback={<section className="dw-view viewer-view"><div className="dw-view-header"><strong>3D</strong><span className="view-status busy">Starting</span></div><div className="viewer-stage"><div className="viewer-busy" /></div></section>}>
            <MolstarPanel maximized={maximizedView === "viewer"} model={selectedModel} onToggleMaximize={() => toggleMaximized("viewer")} structure={resolvedStructure} structureError={structureError} structureLoading={structureLoading} />
          </Suspense>

          <ModelTable maximized={maximizedView === "table"} onPageChange={setPage} onSelect={selectRow} onToggleMaximize={() => toggleMaximized("table")} page={page} pageSize={PAGE_SIZE} rows={tableRows} selectedModelId={selectedModel?.modelId ?? null} totalRows={dashboard?.filteredCount ?? 0} xLabel={xField} yLabel={yField} />

          <section className={maximizedView === "detail" ? "dw-view detail-view maximized" : "dw-view detail-view"}>
            <div className="dw-view-header tab-header">
              <button className={detailTab === "distribution" ? "active" : undefined} onClick={() => setDetailTab("distribution")} type="button">Distribution</button>
              <button className={detailTab === "cohort" ? "active" : undefined} onClick={() => setDetailTab("cohort")} type="button">Cohort</button>
              {detailTab === "distribution" && <>
                <select aria-label="Distribution field" onChange={(event) => setDistributionField(event.target.value)} title="Data field" value={distributionField}>{source.schema.numericColumns.map((field) => <option key={field} value={field}>{field}</option>)}</select>
                <select aria-label="Distribution representation" onChange={(event) => setDistributionRepresentation(event.target.value as DistributionRepresentation)} title="Representation" value={distributionRepresentation}><option value="histogram">histogram</option><option value="box">box plot</option><option value="rug">rug</option></select>
                <select aria-label="Distribution color" onChange={(event) => setDistributionColor(event.target.value as DistributionColor)} title="Color" value={distributionColor}><option value="method">color: method</option><option value="single">color: fixed</option></select>
              </>}
              <div className="view-spacer" />
              <button aria-label={maximizedView === "detail" ? "Restore detail view" : "Maximize detail view"} onClick={() => toggleMaximized("detail")} title={maximizedView === "detail" ? "Restore" : "Maximize"} type="button">{maximizedView === "detail" ? "▣" : "□"}</button>
            </div>
            {detailTab === "distribution" ? <Histogram colorMode={distributionColor} label={distributionField} methods={source.methods} points={dashboard?.distributionPoints ?? []} representation={distributionRepresentation} /> : <CohortPanel cohort={cohort} detailLimit={detailLimit} loading={cohortLoading} onLimitChange={setDetailLimit} onSelectModel={selectRow} selectedModelId={selectedModel?.modelId ?? null} />}
          </section>
        </div>
      </main>

      <footer className="dw-statusbar">
        <span>{(dashboard?.filteredCount ?? 0).toLocaleString()} rows</span>
        <span>{dashboard?.plotPoints.length.toLocaleString() ?? 0} plotted</span>
        <span title={selectedModel?.modelId}>{selectedModel?.modelId ?? "no selection"}</span>
        <span>{sourceMessage}</span>
      </footer>
    </div>
  );
}
