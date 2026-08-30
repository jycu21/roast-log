import { useEffect, useRef, useState } from "react";
import {
  listIncludes,
  parseList,
  toggleInList,
} from "../../lib/filter-tokens";

/**
 * The token filter popover — field pane on the left, value pane on the right.
 * Ported from the design; shared because every table gets the same one.
 *
 * It owns no filter state. It edits a local draft and hands a patch of search
 * params back on Apply; the URL is the only owner (§4).
 *
 * One change from the canvas: values are multi-select. The design drew radio
 * dots because its model was "all, or exactly one". The URL contract is
 * comma-joined lists, so the dots stay and the behaviour becomes additive.
 */

export interface FilterOption {
  value: string;
  label: string;
  count: number;
}

export interface FilterField {
  /** Search-param name. Also the token's identity. */
  key: string;
  label: string;
  kind: "list" | "dateRange";
  options?: FilterOption[];
  /** dateRange only: the two params it writes. */
  fromKey?: string;
  toKey?: string;
}

export type FilterValues = Record<string, string | undefined>;

export function FilterPopover({
  fields,
  values,
  onApply,
}: {
  fields: FilterField[];
  values: FilterValues;
  onApply: (patch: FilterValues) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeKey, setActiveKey] = useState(fields[0]?.key ?? "");
  const [draft, setDraft] = useState<FilterValues>({});
  const containerRef = useRef<HTMLDivElement>(null);

  // Open resets the draft to whatever the URL currently says, so cancelling
  // genuinely cancels rather than leaving a half-edited draft behind.
  const start = () => {
    setDraft({ ...values });
    setActiveKey(fields[0]?.key ?? "");
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const active = fields.find((field) => field.key === activeKey) ?? fields[0];

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : start())}
        className="cursor-pointer rule-dashed-muted bg-transparent px-3.5 py-1.5 text-10 font-semibold tracking-label-lg whitespace-nowrap uppercase hover:border-ink"
      >
        + Add filter
      </button>

      {/* Field pane and value pane sit side by side at every width — the two are
          one control, and stacking them turned picking a filter into scrolling
          past six field names to reach the values. On a phone the popover is
          capped to the viewport (less the filter bar's own 24px gutters) and
          the panes share it proportionally instead. */}
      {open && active ? (
        <div className="absolute top-full left-0 z-40 flex w-[calc(100vw-3rem)] max-w-[468px] items-start pt-2">
          <div className="flex w-[38%] min-w-0 flex-none flex-col rule-ink bg-white py-2 shadow-[6px_6px_0_rgba(17,17,16,0.12)] sm:w-[168px]">
            {fields.map((field) => {
              const selected = field.key === active.key;
              return (
                <button
                  key={field.key}
                  type="button"
                  onClick={() => setActiveKey(field.key)}
                  className={`cursor-pointer px-4 py-2.5 text-left text-12 font-medium ${
                    selected ? "bg-ink text-paper" : "bg-transparent text-slate"
                  }`}
                >
                  {field.label}
                </button>
              );
            })}
          </div>

          <div className="-ml-px flex min-w-0 flex-1 flex-col rule-ink bg-white shadow-[6px_6px_0_rgba(17,17,16,0.12)] sm:w-[300px] sm:flex-none">
            <div className="px-4.5 pt-3 pb-2 text-9 font-semibold tracking-caps-md uppercase text-muted">
              {active.label}
            </div>

            {active.kind === "list" ? (
              <div className="flex max-h-[232px] flex-col overflow-y-auto">
                {(active.options ?? []).map((option) => {
                  const on = listIncludes(draft[active.key], option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          [active.key]: toggleInList(
                            current[active.key],
                            option.value,
                          ),
                        }))
                      }
                      className={`flex cursor-pointer items-center gap-2.5 bg-transparent px-4.5 py-2 text-left text-13 ${
                        on ? "font-semibold" : "font-normal"
                      }`}
                    >
                      <span
                        className={`inline-flex h-3.5 w-3.5 flex-none items-center justify-center rounded-full border ${
                          on ? "border-ink" : "border-ring"
                        }`}
                      >
                        <span
                          className={`block h-[7px] w-[7px] rounded-full ${
                            on ? "bg-ink" : "bg-transparent"
                          }`}
                        />
                      </span>
                      <span className="flex-1">{option.label}</span>
                      <span className="font-mono text-11 text-muted">
                        {option.count}
                      </span>
                    </button>
                  );
                })}
                {(active.options ?? []).length === 0 ? (
                  <span className="px-4.5 py-4 font-mono text-12 text-dim">
                    Nothing to filter on yet.
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="flex items-center gap-2 px-4.5 pt-0.5 pb-3.5">
                <input
                  type="date"
                  aria-label="Roasted from"
                  value={draft[active.fromKey ?? "from"] ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      [active.fromKey ?? "from"]: event.target.value || undefined,
                    }))
                  }
                  className="min-w-0 flex-1 rule-soft bg-white px-2 py-1.5 font-mono text-11 outline-none"
                />
                <span className="flex-none text-11 text-muted">→</span>
                <input
                  type="date"
                  aria-label="Roasted to"
                  value={draft[active.toKey ?? "to"] ?? ""}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      [active.toKey ?? "to"]: event.target.value || undefined,
                    }))
                  }
                  className="min-w-0 flex-1 rule-soft bg-white px-2 py-1.5 font-mono text-11 outline-none"
                />
              </div>
            )}

            <div className="mt-auto grid grid-cols-[1fr_1.7fr] gap-2 rule-t-soft px-4.5 pt-3 pb-3.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="cursor-pointer rule-soft bg-paper px-2.5 py-3 text-10 font-semibold tracking-label-lg uppercase text-slate"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onApply(draft);
                  setOpen(false);
                }}
                className="cursor-pointer bg-ink px-2.5 py-3 text-10 font-semibold tracking-label-lg uppercase text-paper hover:bg-brown-dark"
              >
                Apply filter
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The chips above the table: one per selected value, each individually
 * removable.
 *
 * A date range is ONE chip, not two. The design reads it as a sentence —
 * `Roasted is between 2026-07-24 → 2026-08-01` — and the operator is what
 * carries the meaning when only one end is set, so "is after" and "is before"
 * say something that a chip labelled "From" does not.
 */
export function FilterTokens({
  fields,
  values,
  onChange,
}: {
  fields: FilterField[];
  values: FilterValues;
  onChange: (patch: FilterValues) => void;
}) {
  const tokens: {
    id: string;
    fieldLabel: string;
    op: string;
    label: string;
    onRemove: () => void;
  }[] = [];

  for (const field of fields) {
    if (field.kind === "dateRange") {
      const fromKey = field.fromKey ?? "from";
      const toKey = field.toKey ?? "to";
      const from = values[fromKey];
      const to = values[toKey];
      if (!from && !to) continue;

      tokens.push({
        id: field.key,
        fieldLabel: field.label,
        op: from && to ? "is between" : from ? "is after" : "is before",
        // Two spaces either side of the arrow, per the design. The value span
        // sets `whitespace-pre` so HTML does not collapse them.
        label: [from, to].filter(Boolean).join("  →  "),
        onRemove: () => onChange({ [fromKey]: undefined, [toKey]: undefined }),
      });
      continue;
    }

    for (const value of parseList(values[field.key]) ?? []) {
      tokens.push({
        id: `${field.key}:${value}`,
        fieldLabel: field.label,
        op: "is",
        label:
          field.options?.find((option) => option.value === value)?.label ??
          value,
        onRemove: () =>
          onChange({ [field.key]: toggleInList(values[field.key], value) }),
      });
    }
  }

  return (
    <>
      {tokens.map((token) => (
        <span
          key={token.id}
          className="inline-flex items-center gap-1.5 rule-ink bg-chip py-1.5 pr-2 pl-3"
        >
          <span className="text-10 font-semibold tracking-label-md uppercase">
            {token.fieldLabel}
          </span>
          <span className="text-10 tracking-[0.08em] text-muted">
            {token.op}
          </span>
          <span className="font-mono text-12 whitespace-pre">
            {token.label}
          </span>
          <button
            type="button"
            aria-label={`Remove ${token.fieldLabel} ${token.label}`}
            onClick={token.onRemove}
            className="cursor-pointer bg-transparent px-0.5 text-13 leading-none text-muted hover:text-ink"
          >
            ×
          </button>
        </span>
      ))}
    </>
  );
}
