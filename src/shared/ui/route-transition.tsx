import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";

/**
 * The between-tabs loader.
 *
 * Every tab fetches its own data after it mounts, so a section change used to
 * paint the masthead first and then drop rows, panels and counts in one at a
 * time as each request landed. That flicker is what reads as broken — not the
 * wait itself. This holds a deliberate panel over the CONTENT AREA for a short
 * beat, so a change of section is one movement instead of four.
 *
 * Four decisions worth keeping:
 *
 * - It covers the content, not the viewport. The nav strip and the mobile tab
 *   bar stay put and stay clickable, and — because the panel starts exactly
 *   where the routed page starts — the destination's title is drawn at the
 *   coordinates it will occupy once the panel lifts. Nothing moves at handover.
 * - It fires on SECTION changes only (`/roasts` → `/green-lots`), never on
 *   navigation inside a section. Picking a roast in the log is a URL change
 *   too, and wiping the screen for it would be worse than the popping.
 * - What it draws is the destination's own GRID, wiped in column by column: the
 *   three-column board for Todo, rows for a table. A generic spinner tells you
 *   to wait; this tells you what is arriving, and lands the eye where the real
 *   content will be.
 * - It draws no roast curve. The app refuses to plot a series it did not
 *   measure (§ "no fake graph"), and a decorative one here would be the same
 *   lie in a nicer coat.
 *
 * The beat is fixed rather than tied to the requests. The pages own their own
 * loading states and keep them; this is the curtain, not the progress bar.
 */

/** Long enough to read as deliberate, short enough not to be a toll booth. */
const HOLD_MS = 620;
const FADE_MS = 200;

/** The four tabs, by first path segment. Anything else gets no curtain. */
const SECTIONS: Record<string, string> = {
  worklist: "Todo",
  roasts: "Roast log",
  "green-lots": "Green lots",
  roasters: "Roasters",
};

const sectionOf = (pathname: string): string | null => {
  const segment = pathname.split("/").filter(Boolean)[0] ?? "";
  return segment in SECTIONS ? segment : null;
};

export function RouteTransition() {
  const section = useRouterState({
    select: (state) => sectionOf(state.location.pathname),
  });
  // Shown on first mount as well: the cold load is the longest wait the app
  // ever makes anyone sit through, so it is the one that most needs covering.
  const [shown, setShown] = useState<string | null>(section);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!section) {
      setShown(null);
      return;
    }
    setShown(section);
    setLeaving(false);
    const lift = setTimeout(() => setLeaving(true), HOLD_MS);
    const gone = setTimeout(() => setShown(null), HOLD_MS + FADE_MS);
    return () => {
      clearTimeout(lift);
      clearTimeout(gone);
    };
  }, [section]);

  if (!shown) return null;

  return (
    <Curtain
      // Keyed so a second change restarts the wipe rather than resuming a
      // half-drawn one.
      key={shown}
      section={shown}
      title={SECTIONS[shown] ?? ""}
      leaving={leaving}
    />
  );
}

function Curtain({
  section,
  title,
  leaving,
}: {
  section: string;
  title: string;
  leaving: boolean;
}) {
  const t = useBeat();

  return (
    <div
      // Decorative, and a duplicate of the heading underneath it — so it is
      // hidden from assistive technology rather than announced twice. Screen
      // readers get the real page immediately; the curtain is for eyes only.
      aria-hidden="true"
      className={`absolute inset-x-0 top-0 z-30 h-full min-h-[70vh] overflow-hidden bg-paper transition-opacity duration-200 ${
        leaving ? "opacity-0" : "opacity-100"
      }`}
    >
      {/* The beat, as a rule that fills — the same 2px weight as the masthead
          divider below it, so the panel reads as part of the grid rather than
          a widget parked on top of one. Laid OVER the top edge rather than
          above it: two pixels of flow here would push the title two pixels off
          the place the real masthead puts it, which is the whole point. */}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-hair">
        <div
          className="h-full bg-ink"
          style={{ width: `${(t * 100).toFixed(2)}%` }}
        />
      </div>

      {/* Deliberately the same box as `PageHeader`: same padding, same type,
          same baseline. When the curtain lifts, the title does not move. */}
      <div className="grid grid-cols-[1fr_auto] items-end gap-4 rule-b-heavy px-6 pt-8 pb-6 sm:gap-6 sm:px-10 sm:pt-9">
        <div className="flex flex-col gap-2.5">
          <span className="text-11 font-semibold tracking-caps-xl uppercase text-brass">
            Loading
          </span>
          <div className="text-34 leading-[0.9] font-bold tracking-display sm:text-56">
            {title}
          </div>
        </div>
        <Comb t={t} />
      </div>

      {section === "worklist" ? (
        <BoardWipe t={t} />
      ) : (
        <RowsWipe t={t} pane={section === "roasts"} />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Wipes. Everything is driven by one 0→1 ramp, so nothing can drift out of
   step with anything else.
   --------------------------------------------------------------------------- */

const clamp = (value: number) => Math.min(Math.max(value, 0), 1);

/**
 * One block's share of the beat.
 *
 * Blocks start in order and each takes a quarter of the beat to wipe across,
 * with the last one starting at 60% — so the grid is fully drawn while the
 * panel is still up, and the curtain never lifts on a half-built page.
 */
const stagger = (t: number, index: number, count: number) =>
  clamp((t - (index / Math.max(count, 1)) * 0.6) / 0.25);

const GROUNDS = {
  surface: "bg-surface",
  hair: "bg-hair",
  signal: "bg-signal",
  ink: "bg-ink",
} as const;

/**
 * A block of "content": a bar that wipes across its cell from the left.
 *
 * Two boxes, because the cell and the bar are different things. `cell` is the
 * column the real content will land in and it never moves; the bar inside is
 * what the beat draws. Sized that way, the skeleton keeps the table's columns
 * even while it is still being drawn.
 */
function Block({
  t,
  index,
  count,
  cell,
  height = "h-3",
  tone = "surface",
}: {
  t: number;
  index: number;
  count: number;
  cell: string;
  height?: string;
  tone?: keyof typeof GROUNDS;
}) {
  return (
    <div className={cell}>
      <div
        className={`${height} ${GROUNDS[tone]}`}
        style={{ width: `${(stagger(t, index, count) * 100).toFixed(2)}%` }}
      />
    </div>
  );
}

/** The masthead's right-hand slot: twelve cells, filled by the beat. */
function Comb({ t }: { t: number }) {
  const lit = Math.round(t * 12);

  return (
    <div className="flex gap-1">
      {Array.from({ length: 12 }, (_, cell) => (
        <span
          key={cell}
          className={`h-3 w-[3px] ${cell < lit ? "bg-ink" : "bg-hair"}`}
        />
      ))}
    </div>
  );
}

/** Todo: the three-column board, signal column and all. */
function BoardWipe({ t }: { t: number }) {
  const columns = [
    { cards: 3, signal: false },
    { cards: 2, signal: false },
    { cards: 2, signal: true },
  ];

  return (
    <div className="grid rule-b-heavy lg:grid-cols-3">
      {columns.map((column, index) => (
        <div
          key={index}
          className={`flex flex-col gap-6 rule-r-ink rule-b-hair px-6 py-7 last:border-r-0 sm:px-8 ${
            column.signal ? "bg-signal" : ""
          }`}
        >
          <Block
            t={t}
            index={index}
            count={4}
            cell="w-28"
            height="h-2"
            tone="ink"
          />
          {Array.from({ length: column.cards }, (_, card) => (
            <div key={card} className="flex flex-col gap-2.5">
              <Block
                t={t}
                index={index + card}
                count={5}
                cell={card % 2 ? "w-[62%]" : "w-[78%]"}
                height="h-4"
              />
              <Block
                t={t}
                index={index + card + 1}
                count={6}
                cell={card % 2 ? "w-[34%]" : "w-[46%]"}
                height="h-2.5"
                tone="hair"
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Where the roast log's divider currently sits.
 *
 * Read rather than imported: the pane is the roasts feature's, and shared code
 * does not reach into a feature. What it CAN do is read the same preference the
 * user set — and it has to, because a divider that lands 100px from where the
 * real one lands is precisely the jump this panel exists to prevent. The design
 * default is 460px, which is also the answer for anyone who never dragged it.
 */
const paneWidth = (): number => {
  const stored = Number(
    globalThis.localStorage?.getItem("roast-log:pane-width"),
  );
  return Number.isFinite(stored) && stored > 0 ? stored : 460;
};

/**
 * Everything else is a table: a column head, then rows of a name and a handful
 * of numbers. The roast log carries its detail pane too, because that divider
 * is the first thing your eye looks for on that page.
 */
function RowsWipe({ t, pane }: { t: number; pane: boolean }) {
  const rows = Array.from({ length: 8 }, (_, row) => row);
  const count = rows.length;

  return (
    <div
      style={{ "--pane-w": `${paneWidth()}px` } as React.CSSProperties}
      className={pane ? "lg:grid lg:grid-cols-[minmax(0,1fr)_var(--pane-w)]" : ""}
    >
      <div className={pane ? "lg:rule-r-ink" : ""}>
        <div className="flex items-center gap-6 rule-b-ink px-6 py-3.5 sm:px-10">
          <Block t={t} index={0} count={count} cell="w-16" height="h-2" tone="hair" />
          <Block t={t} index={0} count={count} cell="w-12" height="h-2" tone="hair" />
          <span className="flex-1" />
          <Block t={t} index={1} count={count} cell="w-8" height="h-2" tone="hair" />
          <Block t={t} index={1} count={count} cell="w-8" height="h-2" tone="hair" />
        </div>

        {rows.map((row) => (
          <div
            key={row}
            className="flex items-center gap-6 rule-b-hair px-6 py-5 sm:px-10"
          >
            <Block t={t} index={row} count={count} cell="w-14" height="h-3.5" />
            <Block
              t={t}
              index={row}
              count={count}
              cell={row % 3 === 0 ? "w-[34%]" : "w-[26%]"}
              height="h-3.5"
              tone="hair"
            />
            <span className="flex-1" />
            <Block
              t={t}
              index={row + 1}
              count={count}
              cell="w-10"
              height="h-3.5"
              tone="hair"
            />
            <Block
              t={t}
              index={row + 1}
              count={count}
              cell="w-10"
              height="h-3.5"
              // One row lit, the way the real table marks the roast that wants
              // attention. A skeleton with no accent reads as dead.
              tone={row === 2 ? "signal" : "hair"}
            />
          </div>
        ))}
      </div>

      {pane ? (
        <div className="hidden flex-col gap-6 px-8 py-7 lg:flex">
          <Block t={t} index={1} count={count} cell="w-24" height="h-2" tone="ink" />
          <Block t={t} index={2} count={count} cell="w-[70%]" height="h-6" />
          <div className="flex flex-col gap-3">
            <Block t={t} index={3} count={count} cell="w-full" height="h-2.5" tone="hair" />
            <Block t={t} index={4} count={count} cell="w-[86%]" height="h-2.5" tone="hair" />
            <Block t={t} index={5} count={count} cell="w-[54%]" height="h-2.5" tone="hair" />
          </div>
          <Block t={t} index={6} count={count} cell="w-[40%]" height="h-14" tone="signal" />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The beat, as a 0→1 ramp.
 *
 * Animated in JS rather than CSS because everything on the panel reads from it,
 * and a single source keeps the wipes from drifting a frame apart. Reduced
 * motion gets the finished frame immediately: the panel still covers the pop,
 * it just does not move while it does.
 */
function useBeat(): number {
  const still =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  const [progress, setProgress] = useState(still ? 1 : 0);
  const frame = useRef(0);

  useEffect(() => {
    if (still || typeof requestAnimationFrame !== "function") return;
    const started = performance.now();
    const tick = () => {
      const elapsed = (performance.now() - started) / HOLD_MS;
      setProgress(Math.min(elapsed, 1));
      if (elapsed < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [still]);

  return progress;
}
