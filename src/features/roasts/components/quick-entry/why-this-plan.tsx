import { CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import type { ResolvePlanResponse } from "../../../../shared/api/contracts";

import { SOURCE_LABEL, sourceIsArithmetic } from "../../lib/number-source-label";
import { planBasis } from "../../lib/plan-basis";

/**
 * Only what this panel reads.
 *
 * Structural rather than the full profile type, because the entity and the wire
 * contract describe the same profile with different mutability and this needs
 * neither. Six sourced leaves and a batch size are the whole dependency.
 */
interface ProfileSummary {
  nominalBatchSizeG: number;
  dryingSeconds: { source: string };
  maillardSeconds: { source: string };
  developmentSeconds: { source: string };
  deltaBtC: { source: string };
  dryEndTempC: { source: string };
  firstCrackTempC: { source: string };
}

/**
 * "Why this plan?" — the reasoning, on request.
 *
 * COLLAPSED BY DEFAULT, and that is the whole point. The normal path is choose,
 * glance, roast; nobody standing at a machine needs the electorate. This opens
 * only when somebody asks.
 *
 * EVERYTHING HERE IS READ FROM THE RETURNED DECISION SNAPSHOT. Nothing is
 * recomputed in the browser — if the UI worked out its own answer it would
 * eventually disagree with the plan it is explaining, and the explanation is
 * worth less than nothing once that happens.
 *
 * The engine's own vocabulary stays out: no gates, no policy objects, no voter
 * mechanics, no branch numbers. Those are how the resolver talks to itself.
 */
export function WhyThisPlan({
  resolution,
  profile,
  machineName,
  profileLabel,
  standalone = false,
}: {
  resolution: ResolvePlanResponse;
  profile: ProfileSummary | null;
  machineName: string | null;
  /**
   * How the batch profile is named on screen — machine plus its own nominal
   * batch size. The backend publishes no durable display label for a
   * MachineBatchProfile, so nothing here invents one; absent, this falls back
   * to the same two facts assembled locally.
   */
  profileLabel?: string | null;
  /**
   * True when this panel IS the screen rather than a disclosure inside one.
   *
   * It does two things, and they are the same decision: the panel opens by
   * default, and it states the plan's basis itself. Inside quick entry the
   * basis line already sits two rows above in "where this plan comes from", and
   * repeating it would print "New coffee" twice on one dialog.
   */
  standalone?: boolean;
}) {
  const decision = resolution.decision;
  const basis = planBasis(resolution);

  /**
   * A disclosure inside quick entry, plain content on its own page.
   *
   * Standalone drops the <summary> rather than opening it: a twisty labelled
   * "Why this plan?" directly under a page titled "Why this plan" is a control
   * that closes the thing you navigated to.
   */
  const Frame = standalone ? "div" : "details";

  return (
    <Frame
      {...(standalone ? {} : { open: false })}
      className={standalone ? "" : "rule-b-ink px-6 py-3 sm:px-8"}
    >
      {standalone ? null : (
        <summary className="cursor-pointer text-9 font-semibold tracking-caps-md uppercase text-muted">
          Why this plan?
        </summary>
      )}

      <div className="flex flex-col gap-4 pt-3.5 pb-1">
        {/* What the plan was actually built on, first — it is the answer to the
            question the panel asks, and everything below it is detail. Read
            from the resolve response, never assembled from a static template. */}
        {standalone && basis ? (
          <Block label="Basis">
            <p className="flex flex-wrap items-baseline gap-2" data-why-basis={basis.kind}>
              <span className="text-9 font-semibold tracking-caps-md uppercase">
                {basis.headline}
              </span>
              <span className="text-12">{basis.detail}</span>
            </p>
          </Block>
        ) : null}

        <Block label="Machine & batch">
          <p className="text-12">
            {profileLabel ??
              [machineName, profile ? `${profile.nominalBatchSizeG} g` : null]
                .filter(Boolean)
                .join(" · ")}
          </p>
          <p className="text-11 text-muted">
            {calibrated(profile)
              ? "Calibrated profile · some numbers have been measured and approved."
              : "Starting profile · none of its numbers have been validated yet."}
          </p>
        </Block>

        <Block label="Coffee">
          {decision.featuresUsed.length === 0 ? (
            <p className="text-11 text-muted">
              No measured property of this coffee changed the plan.
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {decision.featuresUsed.map((feature) => (
                <li key={feature.name} className="text-12">
                  <span className="font-mono">
                    {FEATURE_LABEL[feature.name] ?? feature.name} {feature.value}
                    {FEATURE_UNIT[feature.name] ?? ""}
                  </span>
                  <span className="block text-11 text-muted">
                    {AFFECTED[feature.name] ?? "used by this decision"}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Recorded, and honestly labelled as unused. Saying a coffee is
              washed does not mean washed changed anything, and implying it did
              would invent a rule nobody wrote. */}
          {decision.context.length > 0 ? (
            <p className="pt-1 text-11 text-muted">
              {decision.context.join(" · ")} — recorded as context · not used
              automatically yet
            </p>
          ) : null}

          {decision.featuresIgnored.length > 0 ? (
            <p className="text-11 text-muted">
              {decision.featuresIgnored
                .map(
                  (feature) =>
                    `${FEATURE_LABEL[feature.name] ?? feature.name} ${feature.value}${FEATURE_UNIT[feature.name] ?? ""}`,
                )
                .join(" · ")}{" "}
              — recorded, not used by this decision
            </p>
          ) : null}
        </Block>

        <Block label="History">
          <History resolution={resolution} />
        </Block>

        {/* Only when there IS one. A plan with no borrowed basis says nothing
            about starting points, rather than saying "none" in a place that
            would teach the reader to skim past it. */}
        {resolution.startingPoint?.chosen ? (
          <Block label="Starting point">
            <StartingPoint chosen={resolution.startingPoint.chosen} />
          </Block>
        ) : null}

        <Block label="Cup goal">
          <p className="text-12">
            {CUP_GOAL_META[resolution.cupGoal]?.label ?? resolution.cupGoal}
          </p>
          <p className="text-11 text-muted">
            {/* What it is, and what it is NOT: an intent that shifts finishing
                targets, never evidence about the machine. */}
            Shifts the Maillard, development and ΔBT windows. It is an intent for
            the cup, not a measurement of the machine.
          </p>
        </Block>

        <Block label="Where the numbers come from">
          <Sources resolution={resolution} />
        </Block>
      </div>
    </Frame>
  );
}

/**
 * History, in the words of the decision that was actually returned.
 *
 * Never recomputed here. If the resolver says nothing moved, this says nothing
 * moved — it does not go looking for a second opinion.
 */
function History({ resolution }: { resolution: ResolvePlanResponse }) {
  const copied = resolution.sameLotPlanBasis;
  const correction = resolution.historyCorrection;
  const corrected = correction?.corrected ?? [];
  const borrowed = resolution.startingPoint?.chosen;

  /**
   * A borrowed plan's history section states what this coffee HAS, which is
   * nothing.
   *
   * This is the sentence the whole feature turns on. The plan came from
   * somewhere, and the reader must not be able to mistake where: no history for
   * this coffee, none for this process where that is true, and a starting point
   * chosen by a person — described in its own block below, never as history.
   */
  if (borrowed) {
    const history = resolution.startingPoint!.history;
    return (
      <>
        <p className="text-12">
          {history.processLabel != null && !history.processRoastedBefore
            ? `No established ${history.processLabel} history.`
            : "No established history for this coffee on this batch profile."}
        </p>
        <p className="text-11 text-muted">
          This plan was not based on this coffee's own roasts, because it has
          none here.
        </p>
      </>
    );
  }

  if (copied)
    return (
      <>
        <p className="text-12">Copied from Roast {copied.sourceBatch}.</p>
        {copied.sourceProfileRevision !== resolution.profileRevision ? (
          <p className="text-11 text-muted">
            The batch profile has changed since that roast.
          </p>
        ) : null}
      </>
    );

  if (corrected.length > 0)
    return (
      <p className="text-12">
        Other coffees you have roasted on this profile moved{" "}
        {corrected.map((axis) => AXIS_LABEL[axis]).join(" and ")}.
      </p>
    );

  if (resolution.relevantLots.length > 0)
    return (
      <p className="text-12">
        {resolution.relevantLots.length} other coffee
        {resolution.relevantLots.length === 1 ? "" : "s"} on this profile{" "}
        {resolution.relevantLots.length === 1 ? "was" : "were"} checked. None of
        them changed this plan.
      </p>
    );

  return (
    <p className="text-12 text-muted">
      No same-profile history changed this plan.
    </p>
  );
}

/**
 * The borrowed starting point, named and bounded.
 *
 * Every fact printed here is read from the plan's own immutable snapshot, so
 * renaming the source lot or withdrawing its approval later cannot change what
 * this plan says it was built on.
 *
 * THE LAST LINE IS THE POINT. An operator reading this months later must be
 * able to tell that borrowing a Honey roast for a Red Honey was a person's
 * hypothesis and not the app's conclusion, because nothing else in the record
 * distinguishes the two.
 */
function StartingPoint({
  chosen,
}: {
  chosen: NonNullable<NonNullable<ResolvePlanResponse["startingPoint"]>["chosen"]>;
}) {
  return (
    <>
      <p className="text-12">
        Roast {chosen.sourceBatch} · {chosen.sourceLotName}
        {chosen.sourceProcess ? ` · ${chosen.sourceProcess}` : ""}
      </p>
      <p className="text-11 text-muted">
        Chosen manually as an intentional starting guess.
      </p>
      <p className="text-11 text-muted">
        This does not mean the processes are considered equivalent.
      </p>
      <p className="text-11 text-muted">
        {chosen.borrowedSequenceBasis === "EXECUTED"
          ? "Borrowed the sequence that roast actually executed."
          : "Borrowed the sequence that roast planned — its corrections were not recorded."}
      </p>
    </>
  );
}

/**
 * What each headline number rests on.
 *
 * CALCULATED IS NOT VALIDATED. A value can be arithmetic performed on two
 * guesses and still print to one decimal place; the label says how it was
 * arrived at, and where the inputs were estimates it says that too. Nothing
 * here gets a success badge for being computable.
 */
function Sources({ resolution }: { resolution: ResolvePlanResponse }) {
  const plan = resolution.resolvedPlan;
  if (!plan) return null;
  const targets = plan.resolvedTargets.sources;

  const rows: { label: string; source: string }[] = [
    { label: "Charge", source: plan.resolvedChargeSource },
    { label: "Drying", source: targets.dryingSeconds },
    { label: "Maillard", source: targets.maillardSeconds },
    { label: "Development", source: targets.developmentSeconds },
    { label: "ΔBT", source: targets.deltaBtC },
  ];

  const anyArithmetic = rows.some((row) => sourceIsArithmetic(row.source));

  return (
    <>
      <dl className="flex flex-col gap-1">
        {rows.map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-[1fr_auto] items-baseline gap-3"
          >
            <dt className="text-11 text-muted">{row.label}</dt>
            <dd className="text-11">{SOURCE_LABEL[row.source] ?? row.source}</dd>
          </div>
        ))}
      </dl>
      {anyArithmetic ? (
        <p className="pt-1 text-11 text-muted">
          Calculated means worked out from the numbers above — not measured, and
          no more trustworthy than what went into it.
        </p>
      ) : null}
    </>
  );
}

function Block({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <span className="text-9 font-semibold tracking-caps uppercase text-muted">
        {label}
      </span>
      {children}
    </section>
  );
}

/** A profile is calibrated once any leaf has been approved as a default. */
const calibrated = (profile: ProfileSummary | null): boolean => {
  if (!profile) return false;
  return (
    profile.dryingSeconds.source === "MACHINE_DEFAULT" ||
    profile.maillardSeconds.source === "MACHINE_DEFAULT" ||
    profile.developmentSeconds.source === "MACHINE_DEFAULT" ||
    profile.deltaBtC.source === "MACHINE_DEFAULT" ||
    profile.dryEndTempC.source === "MACHINE_DEFAULT" ||
    profile.firstCrackTempC.source === "MACHINE_DEFAULT"
  );
};

const FEATURE_LABEL: Record<string, string> = {
  densityGramsPerLitre: "Density",
  moisturePct: "Moisture",
};

const FEATURE_UNIT: Record<string, string> = {
  densityGramsPerLitre: " g/L",
  moisturePct: "%",
};

const AFFECTED: Record<string, string> = {
  densityGramsPerLitre: "affected the charge decision",
  moisturePct: "affected the early-energy decision",
};

const AXIS_LABEL: Record<string, string> = {
  charge: "the charge",
  earlyEnergy: "the early energy",
};
