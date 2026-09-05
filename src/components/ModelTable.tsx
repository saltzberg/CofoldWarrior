import type { ModelRow } from "../domain/types";

interface ModelTableProps {
  rows: ModelRow[];
  page: number;
  pageSize: number;
  totalRows: number;
  selectedModelId: string | null;
  xLabel: string;
  yLabel: string;
  maximized: boolean;
  onToggleMaximize: () => void;
  onPageChange: (page: number) => void;
  onSelect: (row: ModelRow) => void;
}

function formatNumber(value: number | null): string {
  if (value === null) return "—";
  return Math.abs(value) >= 1000 ? value.toPrecision(4) : value.toFixed(3);
}

export function ModelTable({
  rows,
  page,
  pageSize,
  totalRows,
  selectedModelId,
  xLabel,
  yLabel,
  maximized,
  onToggleMaximize,
  onPageChange,
  onSelect,
}: ModelTableProps) {
  const pageCount = Math.max(1, Math.ceil(totalRows / pageSize));
  const start = totalRows === 0 ? 0 : page * pageSize + 1;
  const end = Math.min(totalRows, (page + 1) * pageSize);

  return (
    <section className={maximized ? "dw-view table-view maximized" : "dw-view table-view"}>
      <div className="dw-view-header">
        <strong>Table</strong>
        <span>
          {start.toLocaleString()}–{end.toLocaleString()} / {totalRows.toLocaleString()}
        </span>
        <div className="view-spacer" />
        <button
          disabled={page === 0}
          onClick={() => onPageChange(page - 1)}
          title="Previous page"
          type="button"
        >
          ‹
        </button>
        <button
          disabled={page + 1 >= pageCount}
          onClick={() => onPageChange(page + 1)}
          title="Next page"
          type="button"
        >
          ›
        </button>
        <button
          aria-label={maximized ? "Restore table" : "Maximize table"}
          onClick={onToggleMaximize}
          title={maximized ? "Restore" : "Maximize"}
          type="button"
        >
          {maximized ? "▣" : "□"}
        </button>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>System</th>
              <th>Method</th>
              <th>Seed</th>
              <th>Sample</th>
              <th title={xLabel}>X</th>
              <th title={yLabel}>Y</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                className={row.modelId === selectedModelId ? "selected" : undefined}
                key={row.modelId}
                onClick={() => onSelect(row)}
              >
                <td className="mono" title={row.modelId}>
                  {row.modelId}
                </td>
                <td>{row.systemId}</td>
                <td>{row.method}</td>
                <td>{row.seed ?? "—"}</td>
                <td>{row.sample ?? "—"}</td>
                <td className="number">{formatNumber(row.x)}</td>
                <td className="number">{formatNumber(row.y)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
