import { EMPTY } from "../../../../shared/lib/format";
import { BIAS_LABEL } from "../../../../entities/roast/batch-profile";
import { CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import { SectionHeading } from "./section-heading";

/** The roast's own saved plan. Loose, so the codegen shape can gain fields. */
export interface StoredPlan {
  chargeBias: string;
  cupGoal: string;
  chargeTempC: { display: string };
  drying: { display: string };
  maillard: { display: string };
  firstCrackProjected: { display: string };
  development: { display: string };
  deltaBtC: { display: string };
  referenceRoast?: { batch: string; greenLot: { name: string } } | null;
}

/**
 * PLAN — what this roast was aiming at, as it was decided at the time.
 *
 * THE STORED SNAPSHOT, NEVER TODAY'S PROFILE. Re-resolving the plan against the
 * current batch profile would mean calibrating a number silently rewrites what
 * every past roast claims it was planning, and the record would stop describing
 * the roast that actually ran. So every value here comes off the saved plan and
 * the section says out loud that it is historical.
 */
export function PlanSection({
  plan,
  machineName,
  profileLabel,
  experiment,
}: {
  plan: StoredPlan | null;
  machineName: string | null;
  profileLabel: string | null;
  /**
   * What this roast was testing, when it was testing anything.
   *
   * One line, here, because the plan is what the experiment was built around —
   * and a plan read six months later without it looks like an ordinary roast
   * that inexplicably differs from its neighbours. The conclusion and the
   * controls stay in NEXT, where the work is.
   */
  experiment: { hypothesis: string; intendedChange: string } | null;
}) {
  return (
    <section className="flex flex-col">
      <SectionHeading>Plan</SectionHeading>

      {experiment ? (
        <p className="px-6 pb-3 text-11 leading-snug text-pretty lg:pr-10 lg:pl-6.5">
          <span className="text-9 tracking-label uppercase text-muted">
            Testing{" "}
          </span>
          {experiment.hypothesis}
          <span className="text-muted"> · {experiment.intendedChange}</span>
        </p>
      ) : null}

      {plan === null ? (
        <p className="px-6 pb-4 text-12 text-muted lg:pr-10 lg:pl-6.5">
          No plan was saved for this roast. Planning is optional, so this is
          normal — there is simply nothing to compare against.
        </p>
      ) : (
        <div className="flex flex-col gap-2 px-6 pb-4 lg:pr-10 lg:pl-6.5">
          <span className="text-10 text-muted">
            {[machineName, profileLabel].filter(Boolean).join(" · ") || EMPTY}
          </span>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 @[420px]:grid-cols-3">
            <Row term="Charge" value={`${plan.chargeTempC.display}°`} />
            <Row term="Charge bias" value={label(BIAS_LABEL, plan.chargeBias)} />
            <Row term="Cup goal" value={goalLabel(plan.cupGoal)} />
            <Row term="Drying" value={plan.drying.display} />
            <Row term="Maillard" value={plan.maillard.display} />
            <Row term="First crack" value={plan.firstCrackProjected.display} />
            <Row term="Development" value={plan.development.display} />
            <Row term="ΔBT" value={plan.deltaBtC.display} />
          </dl>
          {plan.referenceRoast ? (
            <p className="text-10 text-muted">
              Built on batch {plan.referenceRoast.batch} ·{" "}
              {plan.referenceRoast.greenLot.name}
            </p>
          ) : null}
          <p className="text-10 text-dim">
            As planned at the time. Later changes to the batch profile do not
            rewrite it.
          </p>
        </div>
      )}
    </section>
  );
}

function Row({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-8 font-semibold tracking-caps uppercase text-muted">
        {term}
      </dt>
      <dd className="font-mono text-12">{value || EMPTY}</dd>
    </div>
  );
}

const label = (table: Record<string, string>, key: string): string =>
  table[key] ?? key;
const goalLabel = (goal: string): string =>
  CUP_GOAL_META[goal as keyof typeof CUP_GOAL_META]?.label ?? goal;
