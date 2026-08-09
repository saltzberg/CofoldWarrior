import { useEffect, useRef, useState } from "react";
import "molstar/build/viewer/molstar.css";
import type { Viewer as ViewerApi } from "molstar/lib/apps/viewer/app";
import type { ModelRow } from "../domain/types";
import { configureCofoldViewer } from "../lib/molstarCofoldPreset";
import { loadQuantizedOverview } from "../lib/quantizedCofold";

interface MolstarPanelProps {
  ligandId: string | null;
  model: ModelRow | null;
  maximized: boolean;
  onToggleMaximize: () => void;
}

const SAMPLE_LIGAND = "x00011-1";
const SAMPLE_METHOD = "boltz2";
const DEFAULT_COUNT = 500;
const ENSEMBLE_ROOT = "/structures/ensembles/x00011-1-boltz2";
const OVERVIEW_ROOT = "/structures/overviews/x00011-1";
const TOPOLOGY_URL = `${ENSEMBLE_ROOT}/topology.cif`;

function modelId(seed: number, sample: number): string {
  return `${SAMPLE_LIGAND}__${SAMPLE_METHOD}__seed-${seed
    .toString()
    .padStart(2, "0")}__sample-${sample.toString().padStart(2, "0")}`;
}

const SAMPLE_MODELS = Array.from({ length: 100 }, (_, index) =>
  modelId(Math.floor(index / 5) + 1, (index % 5) + 1),
);

function selectedCoordinateUrl(model: ModelRow | null): string | null {
  if (!model || !SAMPLE_MODELS.includes(model.modelId)) return null;
  return `${ENSEMBLE_ROOT}/models/${model.modelId}.dcd`;
}

function formatElapsed(milliseconds: number): string {
  return milliseconds >= 1000
    ? `${(milliseconds / 1000).toFixed(1)} s`
    : `${Math.round(milliseconds)} ms`;
}

export function MolstarPanel({
  ligandId,
  model,
  maximized,
  onToggleMaximize,
}: MolstarPanelProps) {
  const requestedLigand = ligandId ?? SAMPLE_LIGAND;
  const structuresAvailable = requestedLigand === SAMPLE_LIGAND;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<ViewerApi | null>(null);
  const hasStructureRef = useRef(false);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("Starting");
  const [loadedCount, setLoadedCount] = useState(0);
  const [loadedLabel, setLoadedLabel] = useState(
    `${SAMPLE_LIGAND} · 5 methods`,
  );
  const selectedUrl = selectedCoordinateUrl(model);
  const showingSelected =
    loadedCount === 1 && model !== null && loadedLabel === model.modelId;

  async function runLoad(
    viewer: ViewerApi,
    nextCount: number,
    label: string,
    keepCamera: boolean,
    load: () => Promise<unknown>,
  ) {
    setBusy(true);
    setStatus("Loading");
    const started = performance.now();
    const camera =
      keepCamera && hasStructureRef.current
        ? viewer.plugin.canvas3d?.camera.getSnapshot()
        : undefined;

    try {
      await viewer.plugin.clear();
      await load();
      if (camera) {
        viewer.plugin.canvas3d?.requestCameraReset({
          snapshot: camera,
          durationMs: 0,
        });
      }
      hasStructureRef.current = true;
      setLoadedCount(nextCount);
      setLoadedLabel(label);
      setStatus(`${nextCount} · ${formatElapsed(performance.now() - started)}`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Load failed");
    } finally {
      setBusy(false);
    }
  }

  function loadCoordinates(
    viewer: ViewerApi,
    coordinateUrl: string,
    nextCount: number,
    label: string,
    keepCamera: boolean,
  ) {
    return runLoad(viewer, nextCount, label, keepCamera, () =>
      viewer.loadTrajectory({
        model: {
          kind: "model-url",
          url: TOPOLOGY_URL,
          format: "mmcif",
        },
        modelLabel: `${SAMPLE_LIGAND} topology`,
        coordinates: {
          kind: "coordinates-url",
          url: coordinateUrl,
          format: "dcd",
          isBinary: true,
        },
        coordinatesLabel: label,
        preset: "all-models",
      }),
    );
  }

  function loadEnsemble(
    viewer: ViewerApi,
    nextCount: number,
    keepCamera: boolean,
  ) {
    return runLoad(
      viewer,
      nextCount,
      `${SAMPLE_LIGAND} · 5 methods`,
      keepCamera,
      async () => {
        const overview = await loadQuantizedOverview(
          OVERVIEW_ROOT,
          nextCount,
        );
        await viewer.loadStructureFromData(overview.cif, "mmcif", {
          dataLabel: `${SAMPLE_LIGAND} · ${overview.poseCount} poses`,
        });
      },
    );
  }

  function loadSelected() {
    const viewer = viewerRef.current;
    if (!viewer || !model || !selectedUrl) return;
    void loadCoordinates(viewer, selectedUrl, 1, model.modelId, true);
  }

  function loadOverview() {
    const viewer = viewerRef.current;
    if (!viewer) return;
    void loadEnsemble(viewer, DEFAULT_COUNT, true);
  }

  useEffect(() => {
    if (!structuresAvailable || !hostRef.current) return;
    let cancelled = false;
    setBusy(true);

    void (async () => {
      try {
        const module = await import("molstar/lib/apps/viewer/app");
        if (cancelled || !hostRef.current) return;
        const viewer = await module.Viewer.create(hostRef.current, {
          layoutIsExpanded: false,
          layoutShowControls: false,
          layoutShowRemoteState: false,
          layoutShowSequence: false,
          layoutShowLog: false,
          layoutShowLeftPanel: false,
          collapseLeftPanel: true,
          collapseRightPanel: true,
          disableAntialiasing: true,
          pixelScale: 0.75,
          pickScale: 0.65,
          powerPreference: "low-power",
          viewportShowExpand: false,
          viewportShowToggleFullscreen: true,
          viewportShowAnimation: false,
          viewportShowTrajectoryControls: false,
          viewportBackgroundColor: "#101722",
        });
        if (cancelled) {
          viewer.dispose();
          return;
        }
        configureCofoldViewer(viewer.plugin);
        viewerRef.current = viewer;
        await loadEnsemble(viewer, DEFAULT_COUNT, false);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Viewer failed");
        setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
      viewerRef.current?.dispose();
      viewerRef.current = null;
    };
  }, [structuresAvailable]);

  useEffect(() => {
    if (!structuresAvailable || !hostRef.current) return;
    const observer = new ResizeObserver(() => viewerRef.current?.handleResize());
    observer.observe(hostRef.current);
    return () => observer.disconnect();
  }, [structuresAvailable]);

  return (
    <section
      className={
        maximized ? "dw-view viewer-view maximized" : "dw-view viewer-view"
      }
    >
      <div className="dw-view-header">
        <strong>3D</strong>
        <span className="dw-current" title={structuresAvailable ? loadedLabel : requestedLigand}>
          {structuresAvailable ? loadedLabel : requestedLigand}
        </span>
        <span
          className={structuresAvailable && busy ? "view-status busy" : "view-status"}
          title={structuresAvailable ? status : "Structures are not indexed for this ligand"}
        >
          {structuresAvailable ? status : "Unavailable"}
        </span>
        {structuresAvailable && selectedUrl && (
          <button
            disabled={busy}
            onClick={showingSelected ? loadOverview : loadSelected}
            type="button"
          >
            {showingSelected ? "Overview" : "Selected"}
          </button>
        )}
        <div className="view-spacer" />
        <button
          aria-label={maximized ? "Restore 3D view" : "Maximize 3D view"}
          onClick={onToggleMaximize}
          title={maximized ? "Restore" : "Maximize"}
          type="button"
        >
          {maximized ? "▣" : "□"}
        </button>
      </div>
      <div className="viewer-stage">
        {structuresAvailable ? (
          <div className="viewer-host" ref={hostRef} />
        ) : (
          <div className="viewer-unavailable">
            <strong>No indexed structures for {requestedLigand}</strong>
            <span>The bundled 3D sample is {SAMPLE_LIGAND}.</span>
          </div>
        )}
        {structuresAvailable && busy && <div className="viewer-busy" />}
        {structuresAvailable && !busy && <div className="ensemble-count">{loadedCount}</div>}
        {structuresAvailable && model && !selectedUrl && (
          <div
            className="archive-chip"
            title={`${model.structureArchive ?? ""} :: ${model.structureMember ?? ""}`}
          >
            {model.modelId} · archive
          </div>
        )}
      </div>
    </section>
  );
}
