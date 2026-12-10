import { Badge, type BadgeTone } from "../../../../shared/ui/badge";
import { Section } from "../../../../shared/ui/section";
import { EMPTY } from "../../../../shared/lib/format";
import { formatClock } from "../../../../entities/measurement";
import { CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import type { ResolvePlanResponse } from "../../../../shared/api/contracts";
import { planBasis, type PlanBasisKind } from "../../lib/plan-basis";
import { projectRunSheet } from "../../lib/run-sheet-columns";
import { describeAppliedChange } from "../../lib/applied-change";

/**
 * The accepted plan — the last read before the drum is loaded.
 *
 * IT ANSWERS "WHAT AM I ABOUT TO EXECUTE?" FIRST. Where every value came from
 * is the second question, and it has its own screen; putting an AUTHORED or
 * CALCULATED badge beside each of forty numbers would answer the second
 * question so loudly that the first became unreadable. What survives here is
 * one line of basis and, where it applies, one banner saying the profile's
 * numbers have never been validated.
 *
 * EVERYTHING IS THE RESOLVE RESPONSE. No target is computed here, no expected
 * time is invented, no telemetry is implied, and a target the planner returned
 * as null prints an em dash rather than a plausible number.
 */

const BASIS_TONE: Record<PlanBasisKind, BadgeTone> = {
  REFERENCE: "sage",
  SAME_LOT: "sage",
  DEVELOPMENT: "blue",
  NEW_COFFEE: "brown",
  BORROWED_START: "brown",
  NEEDS_CHOICE: "brown",
  UNAVAILABLE: "neutral",
};

export function AcceptedPlan({
  resolution,
  lotName,
  profileLabel,
  intendedChange,
}: {
  resolution: ResolvePlanResponse;
  lotName: string;
  profileLabel: string | null;
  /** The operator's own sentence, when they wrote one. */
  intendedChange: string | null;
}) {
  const plan = resolution.resolvedPlan;
  const basis = planBasis(resolution);
  const applied = resolution.appliedChange;

  if (!plan)
    return (
      <Section eyebrow="Accepted plan">
        <p className="max-w-[56ch] text-13 text-muted">
          {resolution.planningUnavailableBecause ??
            "This machine and batch profile produce no plan, so there is nothing to accept. You can still log the roast and record what happened."}
        </p>
      </Section>
    );

  const targets = plan.resolvedTargets;
  const sheet = projectRunSheet(
    // The machine as it was when the plan resolved, so the columns are the ones
    // the plan was written against.
    { controlChannels: resolution.machineSnapshot.controlChannels },
    plan.resolvedSequence,
    plan.resolvedCues,
  );

  return (
    <>
      <Section eyebrow="Before you roast" title="What you are about to run">
        <dl className="grid max-w-[1000px] gap-x-8 gap-y-4 sm:grid-cols-3">
          <Fact label="Coffee" value={lotName} />
          <Fact label="Machine · batch profile" value={profileLabel ?? EMPTY} />
          <Fact
            label="Cup goal"
            value={CUP_GOAL_META[resolution.cupGoal]?.label ?? resolution.cupGoal}
          />
        </dl>

        {basis ? (
          <p
            className="mt-6 flex flex-wrap items-center gap-2.5"
            data-accepted-basis={basis.kind}
          >
            <Badge tone={BASIS_TONE[basis.kind]}>{basis.headline}</Badge>
            <span className="text-13">{basis.detail}</span>
          </p>
        ) : null}

        {/* Only where there IS one. A plan with no change says nothing about
            changes rather than printing "none" in a place that teaches the eye
            to skip the line. */}
        {applied || intendedChange ? (
          <p
            className="mt-3 flex flex-wrap items-center gap-2.5"
            data-intentional-change
          >
            <Badge tone="blue">Intentional change</Badge>
            <span className="text-13">
              {[applied ? describeAppliedChange(applied) : null, intendedChange]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </p>
        ) : null}

        {/* ONE banner, not a badge per number. Every derived value on an
            uncalibrated profile carries the same source, so stamping each one
            turns a real caveat into wallpaper. */}
        {sheet.unmeasuredBaselines.length > 0 ? (
          <p className="mt-5 max-w-[1000px] rule-hair bg-surface p-3.5 text-11 text-muted">
            <span className="font-bold text-ink">Starting guess</span> · the{" "}
            {sheet.unmeasuredBaselines.join(" and ")} temperature
            {sheet.unmeasuredBaselines.length === 1 ? " this plan leans" : "s this plan leans"}{" "}
            on {sheet.unmeasuredBaselines.length === 1 ? "has" : "have"} not been
            measured on this profile yet.
          </p>
        ) : null}
      </Section>

      <Section eyebrow="Targets" title="Phase windows">
        {/* Capped, not full-bleed. The rules span the page because they are the
            grid; a label and its number sitting a screen apart is not a table,
            it is two columns pretending to be one. */}
        <div className="grid max-w-[760px] gap-x-10 sm:grid-cols-2">
          <Target
            label="Charge"
            value={`${plan.resolvedCharge.value}°C`}
          />
          <Target label="Drying" value={clock(targets.dryingSeconds)} />
          <Target label="Maillard" value={clock(targets.maillardSeconds)} />
          <Target label="Development" value={clock(targets.developmentSeconds)} />
          <Target
            label="ΔBT"
            value={
              targets.deltaBtC
                ? `${targets.deltaBtC.min}–${targets.deltaBtC.max}°C`
                : EMPTY
            }
          />
        </div>
      </Section>

      <Section
        eyebrow="Accepted plan"
        title="Every step"
        action={
          <span className="font-mono text-11 text-muted">
            {sheet.rows.length} steps
          </span>
        }
      >
        <PlanTable sheet={sheet} />
        <p className="mt-4 text-11 text-muted">
          This plan is preserved with the roast. Later changes to a batch profile
          do not rewrite it.
        </p>
      </Section>
    </>
  );
}

/**
 * The full sequence, in the machine's own columns.
 *
 * COLUMNS COME FROM THE MACHINE SNAPSHOT, never from a fixed heat/air/drum
 * list. A fluid bed has no drum to show and a multi-energy roaster has two heat
 * channels; both render exactly what they expose.
 *
 * `Expected` is deliberately absent rather than empty: the planner returns no
 * expected time or trajectory for a step today, and a column of em dashes would
 * advertise a promise the record cannot keep. When those fields arrive, they are
 * two more cells on this row — the shape does not have to change.
 */
function PlanTable({
  sheet,
}: {
  sheet: ReturnType<typeof projectRunSheet>;
}) {
  const grid = {
    gridTemplateColumns: `minmax(140px, 1.1fr) minmax(180px, 1.4fr) repeat(${sheet.columns.length}, minmax(78px, 0.6fr))`,
  };

  return (
    <div className="max-w-[1100px] overflow-x-auto rule-t-heavy">
      <div
        style={grid}
        className="grid min-w-[620px] items-center gap-4 rule-b-ink py-2.5 font-mono text-10 tracking-mono uppercase text-muted"
      >
        <span>Stage</span>
        <span>Wait for</span>
        {sheet.columns.map((column) => (
          <span key={column.channelId} className="text-right">
            {column.label}
          </span>
        ))}
      </div>

      {sheet.rows.map((row) => (
        <div
          key={row.stepId}
          style={grid}
          data-step={row.stepId}
          className="grid min-w-[620px] items-center gap-4 rule-b-hair py-3 text-12"
        >
          <b className="font-bold">{row.stage}</b>
          <span className="font-mono text-11 text-muted">{row.condition}</span>
          {row.cells.map((cell) => (
            <span
              key={cell.channelId}
              data-channel={cell.channelId}
              className="text-right font-mono"
            >
              {cell.text}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rule-t-hair pt-3">
      <dt className="font-mono text-10 tracking-mono uppercase text-muted">
        {label}
      </dt>
      <dd className="mt-1.5 text-15 font-bold tracking-slight">{value}</dd>
    </div>
  );
}

function Target({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-4 rule-b-hair py-2.5">
      <span className="text-12 text-muted">{label}</span>
      <span className="font-mono text-14">{value}</span>
    </div>
  );
}

/** A null window prints an em dash. It is never filled in with a guess. */
const clock = (range: { min: number; max: number } | null): string =>
  range ? `${formatClock(range.min)}–${formatClock(range.max)}` : EMPTY;
