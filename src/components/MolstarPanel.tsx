import { useEffect, useRef, useState } from "react";
import "molstar/build/viewer/molstar.css";
import type { Viewer as ViewerApi } from "molstar/lib/apps/viewer/app";
import type { ModelRow, ResolvedStructure } from "../domain/types";
import { configureCofoldViewer } from "../lib/molstarCofoldPreset";

interface MolstarPanelProps {
  model: ModelRow | null;
  structure: ResolvedStructure | null;
  structureLoading: boolean;
  structureError: string | null;
  maximized: boolean;
  onToggleMaximize: () => void;
}

function formatElapsed(milliseconds: number): string {
  return milliseconds >= 1000
    ? `${(milliseconds / 1000).toFixed(1)} s`
    : `${Math.round(milliseconds)} ms`;
}

export function MolstarPanel({
  model,
  structure,
  structureLoading,
  structureError,
  maximized,
  onToggleMaximize,
}: MolstarPanelProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<ViewerApi | null>(null);
  const hasStructureRef = useRef(false);
  const loadRequest = useRef(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState("Starting");

  useEffect(() => {
    if (!hostRef.current) return;
    let cancelled = false;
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
        setReady(true);
        setBusy(false);
        setStatus("Select a model");
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "Viewer failed");
        setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
      loadRequest.current += 1;
      viewerRef.current?.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !structure || !viewerRef.current) return;
    const request = ++loadRequest.current;
    const viewer = viewerRef.current;
    setBusy(true);
    setStatus("Loading");
    void (async () => {
      const started = performance.now();
      const camera = hasStructureRef.current
        ? viewer.plugin.canvas3d?.camera.getSnapshot()
        : undefined;
      try {
        await viewer.plugin.clear();
        if (structure.storageKind === "byte_range") throw new Error(structure.message);
        if (structure.storageKind === "object") {
          await viewer.loadStructureFromUrl(
            structure.structureUrl,
            structure.structureFormat === "bcif" ? "mmcif" : structure.structureFormat,
            structure.structureFormat === "bcif",
            { label: structure.modelId },
          );
        } else {
          if (structure.frameIndex !== 0) {
            throw new Error("Multi-frame trajectory selection is not yet supported.");
          }
          await viewer.loadTrajectory({
            model: {
              kind: "model-url",
              url: structure.topologyUrl,
              format: structure.topologyFormat === "bcif" ? "mmcif" : structure.topologyFormat,
              isBinary: structure.topologyFormat === "bcif",
            },
            modelLabel: `${structure.modelId} topology`,
            coordinates: {
              kind: "coordinates-url",
              url: structure.coordinatesUrl,
              format: structure.coordinatesFormat,
              isBinary: true,
            },
            coordinatesLabel: structure.modelId,
            preset: "default",
          });
        }
        if (request !== loadRequest.current) return;
        hasStructureRef.current = true;
        if (camera) {
          viewer.plugin.canvas3d?.requestCameraReset({ snapshot: camera, durationMs: 0 });
        }
        setStatus(formatElapsed(performance.now() - started));
      } catch (error) {
        if (request === loadRequest.current) {
          setStatus(error instanceof Error ? error.message : "Load failed");
        }
      } finally {
        if (request === loadRequest.current) setBusy(false);
      }
    })();
  }, [ready, structure]);

  useEffect(() => {
    if (!hostRef.current) return;
    const observer = new ResizeObserver(() => viewerRef.current?.handleResize());
    observer.observe(hostRef.current);
    return () => observer.disconnect();
  }, []);

  const waiting = busy || structureLoading;
  const visibleStatus = structureError ?? status;
  return (
    <section className={maximized ? "dw-view viewer-view maximized" : "dw-view viewer-view"}>
      <div className="dw-view-header">
        <strong>3D</strong>
        <span className="dw-current" title={model?.modelId ?? "No model selected"}>
          {model?.modelId ?? "No selection"}
        </span>
        <span className={waiting ? "view-status busy" : "view-status"} title={visibleStatus}>
          {visibleStatus}
        </span>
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
        <div className="viewer-host" ref={hostRef} />
        {waiting && <div className="viewer-busy" />}
        {!model && !waiting && (
          <div className="viewer-unavailable">
            <strong>Select a table row or plot point</strong>
            <span>The structure is resolved by model_id.</span>
          </div>
        )}
        {model && !structure && !waiting && structureError && (
          <div className="archive-chip">{structureError}</div>
        )}
      </div>
    </section>
  );
}
