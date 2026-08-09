import type { CohortResult, ModelRow } from "../domain/types";

interface CohortPanelProps {
  cohort: CohortResult | null;
  loading: boolean;
  selectedModelId: string | null;
  detailLimit: number;
  onLimitChange: (limit: number) => void;
  onSelectModel: (row: ModelRow) => void;
}

export function CohortPanel({
  cohort,
  loading,
  selectedModelId,
  detailLimit,
  onLimitChange,
  onSelectModel,
}: CohortPanelProps) {
  return (
    <div className="cohort-content">
      <div className="cohort-strip">
        <strong>{cohort?.ligandId ?? "—"}</strong>
        <span>{cohort ? `${cohort.resolvedCount} total` : "0 total"}</span>
        <span>{cohort ? `${cohort.eligibleCount} filtered` : "0 filtered"}</span>
        <select
          aria-label="Detail cohort size"
          onChange={(event) => onLimitChange(Number(event.target.value))}
          value={detailLimit}
        >
          <option value="50">top 50</option>
          <option value="100">top 100</option>
        </select>
      </div>
      {loading ? (
        <div className="compact-empty">Loading…</div>
      ) : (
        <div className="cohort-list">
          {cohort?.detailRows.map((row, index) => (
            <button
              className={selectedModelId === row.modelId ? "cohort-row active" : "cohort-row"}
              key={row.modelId}
              onClick={() => onSelectModel(row)}
              type="button"
            >
              <span className="rank">{index + 1}</span>
              <span className="cohort-model" title={row.modelId}>
                {row.modelId}
              </span>
              <span>{row.method}</span>
              <span>{row.x?.toFixed(3) ?? "—"}</span>
            </button>
          ))}
          {!cohort && <div className="compact-empty">Select a ligand</div>}
        </div>
      )}
    </div>
  );
}
