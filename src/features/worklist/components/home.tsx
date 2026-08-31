import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ChevronRight, Circle, Coffee } from "lucide-react";
import { PageHeader } from "../../../shared/ui/page-header";
import { Section } from "../../../shared/ui/section";
import { Badge, type BadgeTone } from "../../../shared/ui/badge";
import { QuickEntryButton } from "../../../shared/nav/quick-entry-button";
import { RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import {
  EMPTY,
  formatPercent,
  formatScore,
  formatWeekdayDate,
} from "../../../shared/lib/format";
import { scoreColorClass, KEEP_THRESHOLD } from "../../../entities/roast/score";
import { AttentionBand } from "./attention-band";
import { DeferredWork } from "./deferred-work";
import { useDeferredWork } from "../hooks/use-deferred-work";
import { useRecentlyCupped } from "../hooks/use-recently-cupped";
import { useCurrentWork } from "../hooks/use-current-work";

/**
 * Home — the page you open standing in the roastery with nothing in your hands.
 *
 * The redesign replaces the old three-column status board with a single ruled
 * list. The columns were lifecycle order on a wide screen and urgency order on
 * a phone, which meant two trees rendering the same items and disagreeing about
 * how to read them. One list, ordered by the server's own work items, says the
 * same thing at every width.
 *
 * The kinds are still the server's `WorkItemKind`, never a client-side
 * partition of roast status: if the backend later decides a roast has rested
 * long enough to be cupped, this page follows without a frontend change.
 */

/**
 * Tone and label per kind. Sage is work that can be done now, brown is work
 * that needs finishing, neutral is waiting — a thing you cannot act on must not
 * look like a thing you can.
 */
const KIND: Record<string, { label: string; tone: BadgeTone }> = {
  CUP_NOW: { label: "Ready to cup", tone: "sage" },
  ADD_DETAILS: { label: "Needs details", tone: "brown" },
  WAIT: { label: "Resting", tone: "neutral" },
};

/** Urgency order: what you can do now, what needs finishing, what can only wait. */
const KIND_ORDER = ["CUP_NOW", "ADD_DETAILS", "WAIT"];

export function Home() {
  const { projection, lots, loading, error } = useCurrentWork();
  // Deferred work is a separate durable resource: these are things that happen
  // LATER, while the todo list is about now.
  const deferred = useDeferredWork();
  // A roast list, from the endpoint that owns roast lists.
  const recentlyCupped = useRecentlyCupped();
  const navigate = useNavigate();

  if (error) return <AppErrorBoundary error={error} />;

  const items = [...projection.workItems].sort(
    (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
  );

  const cupReferences = projection.attention.cupReferenceRoasts.map((roast) => ({
    id: roast.id,
    batch: roast.batch,
    lotName: roast.greenLot.name,
    roastDate: roast.roastDate,
    dtrPct: roast.dtrPct,
    execution: roast.execution,
    cuppingVerdict: roast.cuppingVerdict,
  }));
  const rechecks = projection.attention.recheckTolerance.map((row) => ({
    lotId: row.greenLot.id,
    lotName: row.greenLot.name,
    missedCount: row.missedCount,
    worstDryDeltaSeconds: row.worstDryDeltaSeconds,
  }));
  const recent = recentlyCupped.rows;
  const today = new Date().toISOString().slice(0, 10);
  const roastTotal = lots.reduce((sum, lot) => sum + lot.stats.roastCount, 0);
  // Most recently roasted first, so "recent coffees" means what it says. A lot
  // that has never been roasted sorts last rather than to the top on an empty
  // string comparison.
  const recentLots = [...lots]
    .sort((a, b) =>
      (b.stats.lastRoastedAt ?? "").localeCompare(a.stats.lastRoastedAt ?? ""),
    )
    .slice(0, 4);

  return (
    <div>
      <PageHeader eyebrow="Roast Log · Home" title="Home">
        <QuickEntryButton className="hidden min-[761px]:flex" />
      </PageHeader>

      <div className="mb-10 flex items-start justify-between gap-6">
        <div>
          <p className="max-w-[540px] text-18 leading-[1.45] tracking-snug">
            Start with the coffee. Carry the learning forward.
          </p>
          <p className="mt-2.5 text-13 text-muted">
            Every plan stays honest about what is known, measured, and still a
            guess.
          </p>
        </div>
        {/* The date is a stamp, not a heading: it says which day's work this
            is without competing with the title. */}
        <p className="hidden text-right font-mono text-10 leading-[1.5] tracking-mono uppercase text-muted sm:block">
          {formatWeekdayDate(today)}
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        <Section
          eyebrow="Needs attention"
          title="Todo"
          className="lg:col-span-7"
          action={
            <span className="font-mono text-11 text-muted">
              {items.length} open
            </span>
          }
        >
          {loading ? <RoutePending /> : null}

          {!loading && items.length === 0 ? (
            <p className="py-6 font-mono text-13 text-dim">
              Everything is cupped. Go roast something.
            </p>
          ) : null}

          <div className="grid">
            {items.map((item) => {
              const kind = KIND[item.kind] ?? {
                label: item.kind,
                tone: "neutral" as BadgeTone,
              };
              return (
                <Link
                  key={item.id}
                  to={
                    item.kind === "CUP_NOW"
                      ? "/roasts/$roastId/cupping"
                      : "/roasts/$roastId"
                  }
                  params={{ roastId: item.roast.id }}
                  className="grid grid-cols-[16px_1fr_auto_16px] items-center gap-3 rule-b-hair py-4 hover:bg-hover"
                >
                  <Circle
                    size={10}
                    aria-hidden
                    fill="currentColor"
                    className={
                      kind.tone === "sage"
                        ? "text-sage"
                        : kind.tone === "brown"
                          ? "text-brown"
                          : "text-dim"
                    }
                  />
                  <span>
                    <b className="block text-13 font-bold">
                      {item.roast.greenLot.name} · Roast {item.roast.batch}
                    </b>
                    {/* The server's own sentence about why this roast is here.
                        Nothing else belongs in the row: a date and a machine
                        name answer questions you are not asking while deciding
                        what to do next. */}
                    <small className="mt-1.25 block text-11 text-muted">
                      {item.note}
                    </small>
                  </span>
                  <Badge tone={kind.tone}>{kind.label}</Badge>
                  <ChevronRight size={15} aria-hidden className="text-muted" />
                </Link>
              );
            })}
          </div>
        </Section>

        <div className="grid content-start gap-8 lg:col-span-5">
          <Section eyebrow="Start here" title="Green coffee">
            <Badge tone="sage">
              {lots.length} {lots.length === 1 ? "lot" : "lots"} · {roastTotal}{" "}
              {roastTotal === 1 ? "roast" : "roasts"}
            </Badge>
            <h3 className="mt-3 mb-1.5 text-18 tracking-heading">
              What are you roasting next?
            </h3>
            <p className="text-12 text-muted">
              Choose a green lot before choosing an approach.
            </p>
            <button
              type="button"
              onClick={() => void navigate({ to: "/green-lots" })}
              className="mt-5.5 flex w-full cursor-pointer items-center justify-center gap-2 rule-ink bg-ink px-4 py-3 text-12 font-bold text-paper hover:bg-brown-dark"
            >
              Open green lots <ArrowRight size={15} aria-hidden />
            </button>
          </Section>
        </div>
      </div>

      <Section
        eyebrow="Recent coffees"
        title="Green lots"
        action={
          <Link
            to="/green-lots"
            className="flex items-center gap-1.5 text-11 text-brown-dark hover:underline"
          >
            View all <ArrowRight size={14} aria-hidden />
          </Link>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {recentLots.map((lot) => (
            <Link
              key={lot.id}
              to="/green-lots/$lotId"
              params={{ lotId: lot.id }}
              className="rule-hair bg-white p-5 hover:border-brown"
            >
              <span className="flex items-center justify-between">
                <Coffee size={20} aria-hidden />
                <Badge tone={lot.stats.roastCount > 0 ? "sage" : "neutral"}>
                  {lot.stats.roastCount}{" "}
                  {lot.stats.roastCount === 1 ? "roast" : "roasts"}
                </Badge>
              </span>
              <h3 className="mt-9 mb-1.5 text-20 tracking-heading">
                {lot.name}
              </h3>
              <p className="text-12 text-muted">
                {[lot.origin, lot.process].filter(Boolean).join(" · ") || EMPTY}
              </p>
              <small className="mt-4 block text-11 text-muted">
                {lot.stats.bestBatch
                  ? `Best batch ${lot.stats.bestBatch} at ${formatScore(lot.stats.bestScore ?? 0)}`
                  : "No reference yet"}
              </small>
            </Link>
          ))}
          {recentLots.length === 0 && !loading ? (
            <p className="font-mono text-13 text-dim">
              No green coffee on the books yet.
            </p>
          ) : null}
        </div>
      </Section>

      <AttentionBand
        cupReferenceRoasts={cupReferences}
        recheckTolerance={rechecks}
      />

      <DeferredWork items={deferred.items} />

      <div className="grid gap-8 md:grid-cols-2">
        <Section eyebrow="Sensory" title="Recently cupped">
          {recent.map((node) => (
            <Link
              key={node.id}
              to="/roasts/$roastId"
              params={{ roastId: node.id }}
              className="grid grid-cols-[34px_1fr_70px_62px] items-center gap-2.5 rule-b-hair py-2.5 hover:bg-hover"
            >
              <span className="font-mono text-12 text-muted">{node.batch}</span>
              <span className="text-14 font-semibold">{node.greenLot.name}</span>
              <span className="text-right font-mono text-12 text-muted">
                {node.metrics.dtrPct == null
                  ? EMPTY
                  : formatPercent(node.metrics.dtrPct)}
              </span>
              <span
                className={`text-right font-mono text-16 font-semibold ${scoreColorClass(
                  node.cupping?.total ?? null,
                )}`}
              >
                {node.cupping ? formatScore(node.cupping.total) : EMPTY}
              </span>
            </Link>
          ))}
          {recent.length === 0 ? (
            <p className="font-mono text-12 text-dim">Nothing scored yet.</p>
          ) : null}
        </Section>

        <Section eyebrow="Across lots" title="Average score by lot">
          {lots.map((lot) => {
            const average = lot.stats.averageScore;
            // 80–90 window, clamped. On an SCA scale that starts at zero every
            // specialty coffee is a nearly-full bar, which answers nothing.
            const barPct =
              average == null
                ? 0
                : Math.min(100, Math.max(0, ((average - 80) / 10) * 100));

            return (
              <div
                key={lot.id}
                className="grid grid-cols-[1fr_120px_56px] items-center gap-3 rule-b-hair py-2.5"
              >
                <span className="text-14 font-semibold">{lot.name}</span>
                <span className="relative block h-2 bg-track">
                  <span
                    className={`absolute inset-y-0 left-0 block ${
                      average != null && average >= KEEP_THRESHOLD
                        ? "bg-brown"
                        : "bg-bar"
                    }`}
                    style={{ width: `${barPct.toFixed(1)}%` }}
                  />
                </span>
                <span className="text-right font-mono text-14">
                  {average == null ? EMPTY : formatScore(average)}
                </span>
              </div>
            );
          })}
        </Section>
      </div>
    </div>
  );
}
