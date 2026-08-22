import {
  describeEvidence,
  suggestedRange,
  type EvidenceGroup,
  type ObservedEvidence,
} from "../../lib/observed-evidence";

/**
 * What this roaster's own log says about ΔBT, shown beside the estimate.
 *
 * THE NUMBER NEVER CHANGES ON ITS OWN. The cup goal's band is a starting
 * heuristic with no source; this is evidence; a suggested range is offered as a
 * button the roaster presses. A personal roast log is small and highly
 * correlated, and software that quietly moved the target because eight roasts
 * clustered somewhere would be claiming more than it knows.
 *
 * HOW MUCH IS PRINTED DEPENDS ON HOW MUCH IS KNOWN. Three readings are listed
 * value by value, because "middle 50% 5.9–6.15°C" off three roasts dresses
 * sparse data as a distribution. Quartiles appear only once there are enough
 * roasts across enough coffees for the shape to mean anything.
 */

const FEW = 5;

const format = (value: number): string =>
  Number.isInteger(value) ? `${value}` : value.toFixed(1);

export function DeltaBtEvidence({
  evidence,
  onAdopt,
}: {
  evidence: ObservedEvidence;
  onAdopt: (range: { low: number; high: number }) => void;
}) {
  const { approved, rejectedUnder, rejectedOver } = evidence;
  const suggestion = suggestedRange(evidence);

  if (approved.n === 0 && rejectedUnder.n === 0 && rejectedOver.n === 0) {
    return (
      <p className="px-6 pb-3 font-mono text-11 text-dim sm:px-8">
        No comparable roasts logged yet — the estimate above is the machine
        baseline.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 px-6 pb-3.5 sm:px-8">
      <Line label="Approved" group={approved} tone="text-brass" />
      <Line label="Rejected · under" group={rejectedUnder} tone="text-muted" />
      <Line label="Rejected · over" group={rejectedOver} tone="text-muted" />

      {suggestion ? (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <span className="font-mono text-11 text-ink">
            Suggested {format(suggestion.low)}–{format(suggestion.high)}°C
          </span>
          <button
            type="button"
            onClick={() => onAdopt(suggestion)}
            className="cursor-pointer rule-ink bg-transparent px-2.5 py-1 text-9 font-semibold tracking-label-md uppercase hover:bg-signal"
          >
            Use suggested range
          </button>
        </div>
      ) : approved.n > 0 ? (
        // Says why there is no suggestion rather than silently omitting one.
        <span className="pt-0.5 font-mono text-11 text-dim">
          Not enough spread across coffees to suggest a range yet.
        </span>
      ) : null}
    </div>
  );
}

function Line({
  label,
  group,
  tone,
}: {
  label: string;
  group: EvidenceGroup;
  tone: string;
}) {
  if (group.n === 0) return null;

  // Few readings: print them. Enough: describe the shape.
  const body =
    group.n <= FEW || group.uniqueCoffeeCount < 2
      ? group.values.map(format).join(", ")
      : `median ${format(group.median!)} · middle 50% ${format(group.q1!)}–${format(group.q3!)}`;

  return (
    <span className="font-mono text-11 text-muted">
      <span className={tone}>{label}</span> {body}°C ·{" "}
      {describeEvidence(group)}
    </span>
  );
}
