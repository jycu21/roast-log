import { useState } from "react";
import {
  SOURCE_CLASSIFICATIONS,
  type SourceClassification,
} from "../../../../entities/roast/source-classification";
import { SOURCE_LONG_LABEL } from "../../lib/source-label";
import { SourceBadge } from "./source-badge";

/**
 * What kind of record this is, and the one deliberate way to change it.
 *
 * CONFIRMING IS AN ACT, not a by-product. Editing the roast, attaching a curve,
 * recording a tasting or adding a note all leave this alone — which is why the
 * control is here, behind its own disclosure, rather than being a field on a
 * form somebody fills in for another reason entirely.
 *
 * And it says exactly what it changes. Confirming that an old roast really
 * happened does NOT claim anybody watched its first crack: the timings above
 * keep saying how they were captured, and this section says so out loud so
 * nobody has to infer it from two labels disagreeing.
 */
export function SourceStatus({
  source,
  onAttest,
  busy,
}: {
  source: SourceClassification;
  onAttest: (classification: SourceClassification, note: string | null) => void;
  busy: boolean;
}) {
  const [note, setNote] = useState("");
  const options = SOURCE_CLASSIFICATIONS.filter(
    (candidate) => candidate !== source,
  );

  return (
    <div className="flex flex-col gap-2 px-6 pb-4 lg:pr-10 lg:pl-6.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-9 font-semibold tracking-caps uppercase text-muted">
          Record
        </span>
        <span className="flex items-baseline gap-2">
          <span className="text-11">{SOURCE_LONG_LABEL[source]}</span>
          <SourceBadge source={source} />
        </span>
      </div>

      <details>
        <summary
          data-testid="confirm-source"
          className="cursor-pointer text-9 font-semibold tracking-caps uppercase text-muted"
        >
          Confirm source
        </summary>
        <div className="flex flex-col gap-2 pt-2">
          <label className="flex flex-col gap-1">
            <span className="text-9 tracking-label uppercase text-muted">
              What confirms it (optional)
            </span>
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Found the notebook page for this batch"
              className="rule-b-soft bg-transparent py-1 text-12 outline-none"
            />
          </label>
          <div className="flex flex-wrap gap-1.5">
            {options.map((candidate) => (
              <button
                key={candidate}
                type="button"
                disabled={busy}
                onClick={() => onAttest(candidate, note.trim() || null)}
                className="cursor-pointer rule-ink px-2.5 py-1.5 text-9 font-semibold tracking-label uppercase hover:bg-surface disabled:opacity-40"
              >
                {SOURCE_LONG_LABEL[candidate]}
              </button>
            ))}
          </div>
          <p className="text-10 text-muted">
            This says what the record IS. It does not change how any of its
            times were captured — a time nobody marked at the machine stays
            marked that way.
          </p>
        </div>
      </details>
    </div>
  );
}
