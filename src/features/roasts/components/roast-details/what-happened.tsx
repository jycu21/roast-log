import { useState } from "react";
import {
  appendClockDigit,
  coerceClockDigits,
  formatClock,
  maskClock,
  parseClock,
  popClockDigit,
} from "../../../../entities/measurement";
import type {
  RoastAttachment,
  RoastEvent,
  RoastMilestone,
} from "../../../../shared/api/contracts";
import type { SourceClassification } from "../../../../entities/roast/source-classification";
import { SourceStatus } from "./source-status";
import { EMPTY } from "../../../../shared/lib/format";
import {
  eventTimeline,
  isAborted,
  MILESTONE_LABEL,
  recoverableMilestones,
} from "../../lib/event-timeline";
import { planVsActual, type PlanVsActualRow } from "../../lib/plan-vs-actual";
import { SectionHeading } from "./section-heading";

/**
 * WHAT HAPPENED — the roast as it was actually observed.
 *
 * A TIMELINE, NOT A GRAPH. There are at most six points, every one written down
 * by hand, and nothing joins them up. No axes, no interpolation between
 * milestones, no rate of rise, no reconstructed series. The application has no
 * continuous telemetry and this section must never imply otherwise.
 *
 * Missing stays missing. A milestone nobody marked has no row — not a row
 * holding a dash that looks like a measurement of nothing, and certainly not a
 * value borrowed from the phase beside it.
 */
export function WhatHappened({
  events,
  plan,
  stored,
  attachments,
  curvePhotoUrl,
  source,
  onAddMissing,
  onCorrect,
  onAttach,
  onAttest,
  busy,
  error,
}: {
  events: readonly RoastEvent[];
  plan: Parameters<typeof planVsActual>[0];
  /** Timings the roast holds as plain fields; an observation still wins. */
  stored: Parameters<typeof planVsActual>[2];
  attachments: readonly RoastAttachment[];
  curvePhotoUrl: string | null;
  source: SourceClassification | null;
  onAddMissing: (milestone: RoastMilestone, atSeconds: number) => void;
  onCorrect: (eventId: string, atSeconds: number) => void;
  onAttach: (file: File) => void;
  onAttest: (classification: SourceClassification, note: string | null) => void;
  busy: boolean;
  error: string | null;
}) {
  const entries = eventTimeline(events);
  const rows = planVsActual(plan, events, stored);
  const aborted = isAborted(events);
  const missing = recoverableMilestones(events);
  const charged = events.some((event) => event.milestone === "CHARGE");

  return (
    <section className="flex flex-col">
      <SectionHeading>What happened</SectionHeading>

      {aborted ? <AbortedBanner events={events} /> : null}

      {entries.length === 0 ? (
        <p className="px-6 pb-4 text-12 text-muted lg:pr-10 lg:pl-6.5">
          Nothing was marked while this roast ran.
        </p>
      ) : (
        <ol data-testid="timeline" className="flex flex-col px-6 pb-2 lg:pr-10 lg:pl-6.5">
          {entries.map((entry) => (
            <li
              key={entry.eventId}
              className="grid grid-cols-[1fr_auto] items-baseline gap-3 rule-b-hair py-2.5"
            >
              <span className="flex flex-col gap-0.5">
                <span className="text-13 font-semibold tracking-slight">
                  {entry.label}
                </span>
                <span className="text-9 tracking-label uppercase text-muted">
                  {/* Never "captured live" for something typed in afterwards. */}
                  {entry.captureLabel}
                  {entry.corrected ? " · corrected" : ""}
                  {entry.abortReason
                    ? ` · ${entry.abortReason.toLowerCase().replaceAll("_", " ")}`
                    : ""}
                </span>
              </span>
              <span className="flex flex-col items-end gap-0.5">
                <span className="font-mono text-14">
                  {entry.atSeconds === null ? EMPTY : formatClock(entry.atSeconds)}
                </span>
                {/* Only ever a reading somebody wrote down. */}
                {entry.observations.map((observation) => (
                  <span
                    key={observation.sensorId}
                    className="font-mono text-11 text-muted"
                  >
                    {observation.value}
                    {observation.unit === "CELSIUS" ? "°C" : ""}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
      )}

      {charged && missing.length > 0 ? (
        <EventRecovery
          missing={missing}
          onAdd={onAddMissing}
          busy={busy}
        />
      ) : null}

      {entries.length > 0 ? (
        <CorrectEvent entries={entries} onCorrect={onCorrect} busy={busy} />
      ) : null}

      {error ? (
        <p
          role="alert"
          className="px-6 pb-3 font-mono text-11 text-status-resting lg:pr-10 lg:pl-6.5"
        >
          {error}
        </p>
      ) : null}

      <PlanVsActual rows={rows} />

      <CurveAttachment
        attachments={attachments}
        curvePhotoUrl={curvePhotoUrl}
        onAttach={onAttach}
        busy={busy}
      />

      {source ? (
        <SourceStatus source={source} onAttest={onAttest} busy={busy} />
      ) : null}
    </section>
  );
}

/**
 * An aborted roast is a real historical record.
 *
 * Marked plainly, never styled as deleted or corrupt: whatever was observed
 * before the abort is still evidence, and the reason is worth more than a
 * warning colour.
 */
function AbortedBanner({ events }: { events: readonly RoastEvent[] }) {
  const abort = events.find((event) => event.milestone === "ABORT");
  return (
    <p className="mx-6 mb-3 rule-ink bg-surface px-3 py-2 text-12 lg:mr-10 lg:ml-6.5">
      <span className="font-semibold tracking-label uppercase">Aborted</span>
      {abort?.abortReason ? (
        <span className="text-muted">
          {" · "}
          {abort.abortReason.toLowerCase().replaceAll("_", " ")}
        </span>
      ) : null}
      <span className="block pt-1 text-muted">
        Everything marked before the abort is kept. This roast has no drop, and
        does not need one.
      </span>
    </p>
  );
}

/**
 * PLAN beside ACTUAL.
 *
 * NO SUCCESS COLOURING. A value outside its window is *different from plan*,
 * which is a fact; painting it red would call it a bad roast, which is a
 * judgement nobody here is entitled to make. The only visual distinction is
 * between a number that exists and one that does not.
 */
function PlanVsActual({ rows }: { rows: readonly PlanVsActualRow[] }) {
  return (
    <div className="flex flex-col px-6 pt-3 pb-4 lg:pr-10 lg:pl-6.5">
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-5 rule-b-ink pb-1.5">
        <span className="text-8 font-semibold tracking-caps uppercase text-muted">
          Phase
        </span>
        <span className="text-right text-8 font-semibold tracking-caps uppercase text-muted">
          Plan
        </span>
        <span className="w-16 text-right text-8 font-semibold tracking-caps uppercase text-muted">
          Actual
        </span>
      </div>
      {rows.map((row) => (
        <div
          key={row.label}
          className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-5 rule-b-hair py-2"
        >
          <span className="text-12">{row.label}</span>
          <span className="text-right font-mono text-12 text-muted">
            {row.plan || EMPTY}
          </span>
          <span
            className="w-16 text-right font-mono text-12"
            title={row.missingBecause ?? undefined}
          >
            {row.actual ?? EMPTY}
          </span>
        </div>
      ))}
      <p className="pt-2 text-10 text-muted">
        Different from plan is not the same as a bad roast.
      </p>
    </div>
  );
}
/**
 * Adding a milestone nobody marked at the time.
 *
 * Forgetting is NORMAL — the roaster had a drum lever in one hand. What this
 * must never do is let the recovered event pass as a live capture, so it is
 * posted as ENTERED_AFTERWARD and the timeline says so from then on.
 */
function EventRecovery({
  missing,
  onAdd,
  busy,
}: {
  missing: readonly RoastMilestone[];
  onAdd: (milestone: RoastMilestone, atSeconds: number) => void;
  busy: boolean;
}) {
  const [adding, setAdding] = useState<RoastMilestone | null>(null);
  const [time, setTime] = useState("");

  return (
    <div className="flex flex-col gap-2 px-6 pb-3 lg:pr-10 lg:pl-6.5">
      <span className="text-9 font-semibold tracking-caps uppercase text-muted">
        Not marked
      </span>
      {adding === null ? (
        <div className="flex flex-wrap gap-1.5">
          {missing.map((milestone) => (
            <button
              key={milestone}
              type="button"
              onClick={() => {
                setAdding(milestone);
                setTime("");
              }}
              className="cursor-pointer rule-ink px-2.5 py-1.5 text-9 font-semibold tracking-label uppercase hover:bg-surface"
            >
              + {MILESTONE_LABEL[milestone]}
            </button>
          ))}
        </div>
      ) : (
        <TimeEntry
          label={MILESTONE_LABEL[adding]}
          value={time}
          onChange={setTime}
          busy={busy}
          onCancel={() => setAdding(null)}
          onSubmit={(seconds) => {
            onAdd(adding, seconds);
            setAdding(null);
          }}
        />
      )}
    </div>
  );
}

function CorrectEvent({
  entries,
  onCorrect,
  busy,
}: {
  entries: ReturnType<typeof eventTimeline>;
  onCorrect: (eventId: string, atSeconds: number) => void;
  busy: boolean;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [time, setTime] = useState("");
  const entry = entries.find((candidate) => candidate.eventId === editing);

  return (
    <div className="flex flex-col gap-2 px-6 pb-3 lg:pr-10 lg:pl-6.5">
      {editing === null || !entry ? (
        <details>
          <summary className="cursor-pointer text-9 font-semibold tracking-caps uppercase text-muted">
            Correct a time
          </summary>
          <div className="flex flex-wrap gap-1.5 pt-2">
            {entries
              .filter((candidate) => candidate.atSeconds !== null)
              .map((candidate) => (
                <button
                  key={candidate.eventId}
                  type="button"
                  onClick={() => {
                    setEditing(candidate.eventId);
                    setTime(formatClock(candidate.atSeconds!));
                  }}
                  className="cursor-pointer rule-soft px-2.5 py-1.5 text-9 font-semibold tracking-label uppercase text-muted hover:border-ink hover:text-ink"
                >
                  {candidate.label}
                </button>
              ))}
          </div>
        </details>
      ) : (
        <TimeEntry
          label={`${entry.label} — correct`}
          value={time}
          onChange={setTime}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSubmit={(seconds) => {
            onCorrect(entry.eventId, seconds);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

/**
 * One time, typed as digits and rendered m:ss — the same mask the edit form
 * uses, so a recovered event is entered the way every other time in the app is.
 */
function TimeEntry({
  label,
  value,
  onChange,
  onSubmit,
  onCancel,
  busy,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  onSubmit: (seconds: number) => void;
  onCancel: () => void;
  busy: boolean;
}) {
  // The digit buffer, held apart from the rendering for the reason the shared
  // mask documents: "4" renders "4:00", so reading the display back would
  // inflate a one-digit buffer to three.
  const [digits, setDigits] = useState(() => coerceClockDigits(value));
  const seconds = parseClock(value) ?? null;

  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-1">
        <span className="text-9 font-semibold tracking-caps uppercase text-muted">
          {label}
        </span>
        <input
          value={value}
          autoFocus
          inputMode="numeric"
          aria-label={label}
          // Same minutes-first mask as every other time in the app, from the
          // one module that owns it. A second copy of these rules would drift.
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const isDigit = /^\d$/.test(event.key);
            const isDelete = event.key === "Backspace" || event.key === "Delete";
            if (!isDigit && !isDelete) {
              if (event.key.length === 1) event.preventDefault();
              return;
            }
            event.preventDefault();
            const next = isDigit
              ? appendClockDigit(digits, event.key)
              : popClockDigit(digits);
            setDigits(next);
            onChange(maskClock(next));
          }}
          onChange={(event) => {
            const next = coerceClockDigits(event.target.value);
            setDigits(next);
            onChange(maskClock(next));
          }}
          placeholder="5:24"
          className="w-24 rule-b-ink bg-transparent py-1 font-mono text-14 outline-none"
        />
      </label>
      <button
        type="button"
        disabled={seconds === null || busy}
        onClick={() => seconds !== null && onSubmit(seconds)}
        className="cursor-pointer bg-ink px-3 py-2 text-9 font-semibold tracking-label uppercase text-paper disabled:opacity-40"
      >
        {busy ? "Saving…" : "Save"}
      </button>
      <button
        type="button"
        onClick={onCancel}
        className="cursor-pointer px-1 py-2 text-9 tracking-label uppercase text-muted underline"
      >
        Cancel
      </button>
    </div>
  );
}

/**
 * The curve screenshot, as a REFERENCE.
 *
 * Nothing here parses it, reads temperatures off it, detects first crack in it,
 * derives a rate of rise from it or draws axes around it. It is a picture the
 * roaster can look at. Structured curve import is a separate future phase.
 */
function CurveAttachment({
  attachments,
  curvePhotoUrl,
  onAttach,
  busy,
}: {
  attachments: readonly RoastAttachment[];
  curvePhotoUrl: string | null;
  onAttach: (file: File) => void;
  busy: boolean;
}) {
  const curve = attachments.find(
    (attachment) => attachment.kind === "CURVE_SCREENSHOT",
  );
  // The stored artifact wins. `curvePhotoUrl` is a legacy field from before
  // artifacts had bytes, kept only so old roasts still show what they have.
  const href = curve?.contentUrl ?? curvePhotoUrl;

  return (
    <div className="flex flex-col gap-2 px-6 pb-5 lg:pr-10 lg:pl-6.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-11">
          <span className="font-semibold">Roast curve</span>
          {curve ? (
            <span className="text-muted">
              {" · "}
              {curve.fileName}
              {/* Type and size, because they say whether the right file
                  arrived. The storage key and the content hash do not, and
                  neither is anybody's business at the machine. */}
              {curve.byteSize > 0
                ? ` · ${Math.max(1, Math.round(curve.byteSize / 1024))} kB`
                : ""}
            </span>
          ) : (
            <span className="text-muted"> · nothing attached yet.</span>
          )}
        </span>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 cursor-pointer rule-ink px-2.5 py-1.5 text-9 font-semibold tracking-label uppercase hover:bg-surface"
          >
            View attachment
          </a>
        ) : (
          <span className="shrink-0 text-9 tracking-label uppercase text-muted">
            Reference only
          </span>
        )}
      </div>

      {/* A PICTURE, and nothing more. Nothing here reads a temperature off it,
          finds a crack in it or draws a rate of rise from it. */}
      <label className="flex w-fit cursor-pointer items-center gap-2 text-9 font-semibold tracking-caps uppercase text-muted hover:text-ink">
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Cleared so choosing the same file twice still fires a change —
            // otherwise a failed upload cannot be retried with the same photo.
            event.target.value = "";
            if (file) onAttach(file);
          }}
          className="sr-only"
        />
        {curve ? "Attach another" : "Choose file"}
      </label>
    </div>
  );
}
