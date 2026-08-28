import { EMPTY, formatDayMonth, formatScore } from "../../../../shared/lib/format";
import type {
  RoastComparison,
  RoastEmpiricalOutcome,
  RoastColourMeasurement,
} from "../../../../shared/api/contracts";
import { SectionHeading } from "./section-heading";

/**
 * CUP — three separate readings of the same roast, kept apart on purpose.
 *
 *   TECHNICAL    what was measured and observed
 *   DESCRIPTIVE  what it tasted of
 *   PREFERENCE   whether it was wanted, and whether it hit the goal
 *
 * THERE IS NO COMBINED SCORE, and there must never be one. "Roast Score 87"
 * would have to weigh a timing miss against a flavour note against somebody's
 * opinion, and the three are not commensurable. Liking a roast does not make it
 * technically correct, and missing a target does not make it taste bad.
 *
 * Ordinary tasting stays light. A controlled comparison is a deliberate,
 * separate act — its fields are not forced onto every cup.
 */
export function CupSection({
  outcome,
  colours,
  comparisons,
  roastId,
  cuppingTotal,
}: {
  outcome: RoastEmpiricalOutcome | null;
  colours: readonly RoastColourMeasurement[];
  /** Comparisons this roast took part in, on either side. */
  comparisons: readonly RoastComparison[];
  roastId: string;
  /** The existing SCA sheet's total, where one was recorded. */
  cuppingTotal: number | null;
}) {
  const technical = outcome?.technical ?? null;
  const descriptive = outcome?.descriptive ?? null;
  const preference = outcome?.preference ?? null;

  return (
    <section className="flex flex-col">
      <SectionHeading>Cup</SectionHeading>

      <Axis label="Technical · measured">
        {technical === null && colours.length === 0 ? (
          <Nothing>Not assessed.</Nothing>
        ) : (
          <dl className="flex flex-col gap-1.5">
            {technical ? (
              <>
                <Line
                  term="Assessment"
                  value={technical.assessmentState.toLowerCase().replaceAll("_", " ")}
                />
                <Line
                  term="Execution"
                  value={technical.roastExecutionValidity.state
                    .toLowerCase()
                    .replaceAll("_", " ")}
                />
                {/* null means nobody looked; [] means somebody looked and saw
                    none. The two are different facts and read differently. */}
                <Line
                  term="Defects"
                  value={
                    technical.observedDefects === null
                      ? "not assessed"
                      : technical.observedDefects.length === 0
                        ? "none observed"
                        : technical.observedDefects
                            .filter((defect) => defect.observed)
                            .map((defect) => defect.type.toLowerCase())
                            .join(", ") || "none observed"
                  }
                />
              </>
            ) : null}
            {colours.map((colour) => (
              <Line
                key={colour.id}
                term="Roast colour"
                value={`${colour.value} · ${colour.scale} · ${colour.sampleForm
                  .toLowerCase()
                  .replace("_", " ")}`}
              />
            ))}
          </dl>
        )}
      </Axis>

      <Axis label="Descriptive · sensory">
        {descriptive === null ? (
          <Nothing>Not tasted yet.</Nothing>
        ) : (
          <div className="flex flex-col gap-2">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 @[420px]:grid-cols-3">
              <Line term="Sweetness" value={num(descriptive.sweetness)} />
              <Line term="Acidity" value={num(descriptive.acidity)} />
              <Line term="Bitterness" value={num(descriptive.bitterness)} />
              <Line term="Body" value={num(descriptive.body)} />
              <Line term="Clarity" value={num(descriptive.clarity)} />
              <Line term="Roastiness" value={num(descriptive.roastiness)} />
              <Line term="Aftertaste" value={num(descriptive.aftertaste)} />
            </dl>
            {descriptive.flavourDescriptors.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {descriptive.flavourDescriptors.map((note) => (
                  <span
                    key={note}
                    className="rule-ink px-2 py-1 text-9 font-semibold tracking-label-md uppercase"
                  >
                    {note}
                  </span>
                ))}
              </div>
            ) : null}
            {descriptive.notes ? (
              <p className="text-12 leading-snug text-pretty">{descriptive.notes}</p>
            ) : null}
          </div>
        )}
        {cuppingTotal !== null ? (
          <p className="pt-2 text-10 text-muted">
            SCA sheet total{" "}
            <span className="font-mono">{formatScore(cuppingTotal)}</span> —
            recorded separately. It judges the cup, not the roast.
          </p>
        ) : null}
      </Axis>

      {comparisons.length > 0 ? (
        <Axis label="Compared with">
          <dl className="flex flex-col gap-1.5">
            {comparisons.map((comparison) => (
              <Line
                key={comparison.id}
                term={`${formatDayMonth(comparison.evaluatedAt)} · ${comparison.evaluationMethod.toLowerCase()} · ${comparison.blindVsKnown.toLowerCase()}`}
                value={comparisonResult(comparison, roastId)}
              />
            ))}
          </dl>
          {/* A human's reading of two cups. Not a score, and not a decision
              anything downstream acts on. */}
          <p className="pt-1 text-10 text-muted">
            Somebody's assessment on the day. Nothing was promoted or retuned
            because of it.
          </p>
        </Axis>
      ) : null}

      <Axis label="Preference · goal fit">
        {preference === null ? (
          <Nothing>No preference recorded.</Nothing>
        ) : (
          <dl className="flex flex-col gap-1.5">
            <Line term="Liked" value={word(preference.preference)} />
            <Line term="Fits the goal" value={word(preference.targetFit)} />
            <Line term="Black" value={yesNo(preference.worksForBlack)} />
            <Line term="Milk" value={yesNo(preference.worksForMilk)} />
            <Line term="Approved" value={yesNo(preference.approvedForRepeat)} />
            <Line term="Reference" value={yesNo(preference.preferredReference)} />
            {preference.notes ? (
              <p className="pt-1 text-12 leading-snug text-pretty">
                {preference.notes}
              </p>
            ) : null}
          </dl>
        )}
      </Axis>
    </section>
  );
}

/** One axis. Its own block, so the three never read as one verdict. */
function Axis({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rule-b-hair px-6 pb-3.5 last:border-b-0 lg:pr-10 lg:pl-6.5">
      <span className="text-9 font-semibold tracking-caps uppercase text-muted">
        {label}
      </span>
      {children}
    </div>
  );
}

function Line({ term, value }: { term: string; value: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-3">
      <dt className="text-11 text-muted">{term}</dt>
      <dd className="font-mono text-12">{value}</dd>
    </div>
  );
}

function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="text-11 text-dim">{children}</p>;
}

/**
 * The result from THIS roast's side of the table.
 *
 * "Preferred A" is meaningless in a pane that never says which one A was, and
 * getting it backwards is the one mistake a comparison must not make.
 */
const comparisonResult = (
  comparison: RoastComparison,
  roastId: string,
): string => {
  const mine = comparison.roastAId === roastId ? "PREFERRED_A" : "PREFERRED_B";
  const theirs = comparison.roastAId === roastId ? "PREFERRED_B" : "PREFERRED_A";
  if (comparison.result === mine) return "this one preferred";
  if (comparison.result === theirs) return "the other preferred";
  return comparison.result === "NO_DIFFERENCE" ? "no difference" : "inconclusive";
};

const num = (value: number | null): string => (value === null ? EMPTY : String(value));
const word = (value: string | null): string =>
  value === null ? EMPTY : value.toLowerCase().replaceAll("_", " ");
const yesNo = (value: boolean | null): string =>
  value === null ? EMPTY : value ? "yes" : "no";
