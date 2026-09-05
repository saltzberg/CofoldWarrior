import { useState } from "react";
import type {
  ColumnFilter,
  ColumnProfile,
  DatasetSchema,
  FilterState,
} from "../domain/types";

interface DynamicFiltersProps {
  schema: DatasetSchema;
  filters: FilterState;
  profiles: Record<string, ColumnProfile>;
  loadingField: string | null;
  onAdd: (field: string) => void;
  onChange: (filters: FilterState) => void;
}

function displayValue(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return Math.abs(value) >= 1000 ? value.toPrecision(5) : value.toFixed(4);
}

export function DynamicFilters({
  schema,
  filters,
  profiles,
  loadingField,
  onAdd,
  onChange,
}: DynamicFiltersProps) {
  const [field, setField] = useState("");
  const active = new Set(filters.columns.map((filter) => filter.field));
  const available = schema.filterableColumns.filter((candidate) => !active.has(candidate));

  function replace(index: number, next: ColumnFilter) {
    onChange({
      ...filters,
      columns: filters.columns.map((filter, candidate) =>
        candidate === index ? next : filter,
      ),
    });
  }

  return (
    <div className="dynamic-filters">
      <div className="add-filter">
        <select
          aria-label="Add metadata filter"
          disabled={loadingField !== null || available.length === 0}
          onChange={(event) => setField(event.target.value)}
          value={field}
        >
          <option value="">Add filter…</option>
          {available.map((name) => (
            <option key={name} value={name}>
              {schema.columns.find((column) => column.name === name)?.config?.label ?? name}
            </option>
          ))}
        </select>
        <button
          disabled={!field || loadingField !== null}
          onClick={() => {
            onAdd(field);
            setField("");
          }}
          type="button"
        >
          {loadingField ? "…" : "+"}
        </button>
      </div>

      {filters.columns.map((filter, index) => {
        const profile = profiles[filter.field];
        const label =
          schema.columns.find((column) => column.name === filter.field)?.config?.label ??
          filter.field;
        return (
          <div className="column-filter" key={filter.field}>
            <div className="column-filter-header">
              <strong title={filter.field}>{label}</strong>
              <button
                aria-label={`Remove ${label} filter`}
                onClick={() =>
                  onChange({
                    ...filters,
                    columns: filters.columns.filter((_, candidate) => candidate !== index),
                  })
                }
                type="button"
              >
                ×
              </button>
            </div>

            {filter.kind === "range" && profile && typeof profile.min === "number" && typeof profile.max === "number" && (
              <div className="range-filter">
                <span>{displayValue(filter.min ?? profile.min)}</span>
                <span>{displayValue(filter.max ?? profile.max)}</span>
                <input
                  aria-label={`${label} minimum`}
                  max={profile.max}
                  min={profile.min}
                  onChange={(event) =>
                    replace(index, { ...filter, min: Number(event.target.value) })
                  }
                  step="any"
                  type="range"
                  value={filter.min ?? profile.min}
                />
                <input
                  aria-label={`${label} maximum`}
                  max={profile.max}
                  min={profile.min}
                  onChange={(event) =>
                    replace(index, { ...filter, max: Number(event.target.value) })
                  }
                  step="any"
                  type="range"
                  value={filter.max ?? profile.max}
                />
              </div>
            )}

            {filter.kind === "search" && (
              <input
                aria-label={`${label} search`}
                onChange={(event) => replace(index, { ...filter, query: event.target.value })}
                placeholder="Contains"
                type="search"
                value={filter.query}
              />
            )}

            {filter.kind === "time" && (
              <div className="time-filter">
                <input
                  aria-label={`${label} start`}
                  onChange={(event) =>
                    replace(index, { ...filter, min: event.target.value || null })
                  }
                  type="datetime-local"
                  value={filter.min ?? ""}
                />
                <input
                  aria-label={`${label} end`}
                  onChange={(event) =>
                    replace(index, { ...filter, max: event.target.value || null })
                  }
                  type="datetime-local"
                  value={filter.max ?? ""}
                />
              </div>
            )}

            {filter.kind === "category" && profile && (
              <div className="category-filter">
                {profile.values.map((value) => (
                  <label key={value}>
                    <input
                      checked={filter.values.includes(value)}
                      onChange={() =>
                        replace(index, {
                          ...filter,
                          values: filter.values.includes(value)
                            ? filter.values.filter((candidate) => candidate !== value)
                            : [...filter.values, value],
                        })
                      }
                      type="checkbox"
                    />
                    <span title={value}>{value}</span>
                  </label>
                ))}
                {profile.nullCount > 0 && (
                  <label>
                    <input
                      checked={filter.includeNull}
                      onChange={() =>
                        replace(index, { ...filter, includeNull: !filter.includeNull })
                      }
                      type="checkbox"
                    />
                    <span>null</span>
                  </label>
                )}
              </div>
            )}

            {filter.kind === "boolean" && (
              <div className="boolean-filter">
                {[true, false].map((value) => (
                  <label key={String(value)}>
                    <input
                      checked={filter.values.includes(value)}
                      onChange={() =>
                        replace(index, {
                          ...filter,
                          values: filter.values.includes(value)
                            ? filter.values.filter((candidate) => candidate !== value)
                            : [...filter.values, value],
                        })
                      }
                      type="checkbox"
                    />
                    <span>{String(value)}</span>
                  </label>
                ))}
                {(profile?.nullCount ?? 0) > 0 && (
                  <label>
                    <input
                      checked={filter.includeNull}
                      onChange={() =>
                        replace(index, { ...filter, includeNull: !filter.includeNull })
                      }
                      type="checkbox"
                    />
                    <span>null</span>
                  </label>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
