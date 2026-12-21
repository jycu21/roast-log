import type { ReactNode } from "react";
import { PHONE, useMediaQuery } from "../../shared/ui/use-media-query";
import { formatClock, formatSheetTime, heldSettings, milestoneOf, MILESTONE_LABEL,
  type RowDiff, type RunSheetColumn, type RunSheetRow } from "./run-sheet";
import "./steps-across.css";

/** The stage's colour bar, from its name: the roaster's stages are typed, not picked. */
export const stageColour = (stage: string) => {
  const name = stage.trim().toLowerCase();
  if (name.startsWith("dry")) return "var(--phase-drying)";
  if (name.startsWith("maillard")) return "var(--phase-maillard)";
  if (name.startsWith("dev") || name.startsWith("first crack") || name === "fc") return "var(--phase-development)";
  return "var(--ink)";
};

/** A note worth showing: not the trigger or stage said again. */
const noteOf = (row: RunSheetRow) => {
  const watch = row.watchFor.trim();
  const plain = [formatSheetTime(row.time), row.stage.trim(), row.time.kind === "BT" ? `BT ${row.time.c} °C` : ""]
    .map((s) => s.toLowerCase());
  return [row.targetSeconds == null ? "" : "Target " + formatClock(row.targetSeconds),
    row.targetC == null ? "" : `Target ${row.targetC} °C`,
    watch === "" || plain.includes(watch.toLowerCase()) ? "" : watch].filter(Boolean).join(" · ");
};

const label = (c: RunSheetColumn) => (c.unit === "" || c.unit === "level" ? c.label : `${c.label} ${c.unit}`);

/**
 * The read-only typed sheet. On a wide screen steps run left to right, one row
 * per setting, with the stage as a colour bar over each step. On a phone steps
 * stay as rows, one line each, grouped under their stage.
 */
export function StepsAcross({ rows, columns, diffs, title }: {
  rows: readonly RunSheetRow[]; columns: readonly RunSheetColumn[]; diffs?: readonly RowDiff[]; title: string;
}) {
  const phone = useMediaQuery(PHONE);
  const cell = (row: RunSheetRow, index: number, column: RunSheetColumn): ReactNode => {
    const value = row.settings[column.id];
    const held = heldSettings(rows, index)[column.id];
    const diff = diffs?.find((d) => d.row.id === row.id);
    if (value != null) {
      if (diff && column.id in diff.settingsWas)
        return <><del className="sa-was"><span className="vh">was </span>{diff.settingsWas[column.id] ?? "—"}</del> <span className="sa-chg">{value}</span></>;
      return value;
    }
    if (held == null) return <span className="sa-unk" title="No setting above to keep">?<span className="vh"> not known</span></span>;
    return <span className="sa-hold" title={`Holds ${held}`}><span className="vh">hold </span>{held}</span>;
  };
  const when = (row: RunSheetRow) => {
    const timeWas = diffs?.find((d) => d.row.id === row.id)?.timeWas;
    const mark = milestoneOf(row);
    return <>
      {formatSheetTime(row.time)}
      {timeWas ? <del className="sa-was"> <span className="vh">was </span>{formatSheetTime(timeWas)}</del> : null}
      {mark ? <span className="sa-ms"> ◆ {MILESTONE_LABEL[mark]}</span> : null}
    </>;
  };
  const notes = rows.flatMap((row) => { const note = noteOf(row); return note ? [{ id: row.id, when: formatSheetTime(row.time), note }] : []; });
  const key = <p className="sa-key"><i className="sa-hold">Grey italic</i> kept from the step before · <b>?</b> no setting yet</p>;
  const noteList = notes.length === 0 ? null : (
    <ul className="sa-notes">{notes.map((n) => <li key={n.id}><b>{n.when}</b> {n.note}</li>)}</ul>
  );

  if (phone) {
    const groups: { stage: string; items: [RunSheetRow, number][] }[] = [];
    rows.forEach((row, index) => {
      const stage = row.stage.trim() || "Steps";
      if (groups.at(-1)?.stage === stage) groups.at(-1)!.items.push([row, index]);
      else groups.push({ stage, items: [[row, index]] });
    });
    return <div className="sa">
      {key}
      {groups.map((group, g) => (
        <div key={`${group.stage}-${g}`} className="sa-group">
          <h3 className="sa-stage"><span aria-hidden="true" style={{ background: stageColour(group.stage) }} />{group.stage}</h3>
          <table className="sa-rows" aria-label={`${group.stage} steps`}>
            <thead><tr>
              <th scope="col" className="sa-th" style={{ width: "40%", textAlign: "left" }}>When</th>
              {columns.map((c) => <th key={c.id} scope="col" className="sa-th">{label(c)}</th>)}
            </tr></thead>
            <tbody>{group.items.map(([row, index]) => (
              <tr key={row.id}>
                <th scope="row" className="sa-when">{when(row)}</th>
                {columns.map((c) => <td key={c.id} className="sa-td">{cell(row, index, c)}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      ))}
      {noteList}
    </div>;
  }

  return <div className="sa">
    {key}
    <div style={{ overflowX: "auto" }}>
      <table className="sa-across" aria-label={title} style={{ minWidth: 140 + rows.length * 64 }}>
        <thead><tr>
          <th scope="col" className="sa-th" style={{ width: 110, textAlign: "left" }}><span className="vh">Setting</span></th>
          {rows.map((row) => (
            <th key={row.id} scope="col" className="sa-th sa-step" style={{ borderTopColor: stageColour(row.stage) }}
              title={row.stage}>{when(row)}</th>
          ))}
        </tr></thead>
        <tbody>{columns.map((c) => (
          <tr key={c.id}>
            <th scope="row" className="sa-name">{label(c)}</th>
            {rows.map((row, index) => <td key={row.id} className="sa-td">{cell(row, index, c)}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
    {noteList}
  </div>;
}
