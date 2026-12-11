import { MILESTONE_LABEL, formatSheetTime, markMilestone, milestoneOf, type RunSheetRow, type SheetMilestone } from "./run-sheet";

const KINDS: SheetMilestone[] = ["DRY_END", "FIRST_CRACK", "DROP"];

/**
 * Which step stands for each milestone, one picker per milestone, under the
 * sheet. Picking a step moves the mark to it; read-only without `onChange`.
 */
export function MilestoneSteps<T extends RunSheetRow>({ rows, onChange }: { rows: readonly T[]; onChange?: (rows: T[]) => void }) {
  const stepName = (row: T) => `${formatSheetTime(row.time)} · ${row.stage.trim() || "Untitled step"}`;
  return (
    <div role="group" aria-label="Milestone steps" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span className="lbl">Milestone steps</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
        {KINDS.map((kind) => {
          const marked = rows.find((row) => milestoneOf(row) === kind);
          return (
            <label key={kind} style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
              <span style={{ fontSize: 13, fontWeight: 500 }}>{MILESTONE_LABEL[kind]}</span>
              {onChange ? (
                <select className="in" style={{ height: 40, minWidth: 0 }} value={marked?.id ?? ""}
                  onChange={(event) => onChange(markMilestone(rows, kind, event.target.value || null))}>
                  <option value="">No step</option>
                  {rows.map((row) => <option key={row.id} value={row.id}>{stepName(row)}</option>)}
                </select>
              ) : (
                <span style={{ fontSize: 14 }}>{marked ? stepName(marked) : "No step"}</span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}

