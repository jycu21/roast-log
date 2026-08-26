import {
  addClockRanges,
  formatRange,
  parseRange,
  toRange,
} from "../../../../entities/measurement";
import { CUP_GOALS, CUP_GOAL_META } from "../../../../entities/roast/cup-goal";
import { EMPTY } from "../../../../shared/lib/format";
import { withProfileDefaults, type PlanDraft } from "../../lib/plan-draft";
import { BIASES, BIAS_LABEL, profileById } from "../../../../entities/roast/batch-profile";
import { M10_CONFIG } from "../../../../entities/roast/machine";
import {
  planningAvailability,
  profilesForMachine,
  selectMachine,
  selectProfile,
  type MachineOption,
  type ProfileOption,
} from "../../lib/machine-selection";
import { DeltaBtEvidence } from "./delta-bt-evidence";
import type { ObservedEvidence } from "../../lib/observed-evidence";

/**
 * The plan step — quick entry's optional second screen.
 *
 * OPTIONAL IS THE POINT. "Skip the plan" sits beside "Save plan" as an equal
 * button, not as a link or an X, because the whole reason quick entry exists is
 * to log a roast in seconds while it is still in the drum. A plan that has to
 * be filled in to get out of the form would defeat the screen it is attached
 * to.
 *
 * Two independent halves feed the targets:
 *   the tolerance chips reset charge and drying
 *   the cup goal chips reset Maillard, development and ΔBT
 * Both then stay editable. Changing either intentionally DISCARDS hand edits to
 * the fields it owns — picking "Milk" after typing a Maillard range means you
 * want Milk's Maillard, and silently keeping the old number would leave a plan
 * that matches neither.
 *
 * First crack and ΔBT are read-only: FC is drying + Maillard, and ΔBT belongs
 * to the goal. Neither is stored.
 */

export interface ReferenceOption {
  id: string;
  batch: string;
  lotName: string;
  /** "5:06 · 8:31 · 9:43" — what the roast actually did. */
  actuals: string;
  status: string;
}

export function PlanStep({
  draft,
  onChange,
  lotName,
  machines,
  profiles,
  references,
  deltaBtEvidence,
  onBack,
  onSkip,
  onSave,
  onRunSheet,
  saving,
}: {
  draft: PlanDraft;
  onChange: (next: PlanDraft) => void;
  lotName: string;
  machines: readonly MachineOption[];
  /** Every machine's profiles. Filtered to the selected machine below. */
  profiles: readonly ProfileOption[];
  references: readonly ReferenceOption[];
  /** This roaster's own history. Null while it loads; never auto-applied. */
  deltaBtEvidence: ObservedEvidence | null;
  onBack: () => void;
  onSkip: () => void;
  onSave: () => void;
  onRunSheet: () => void;
  saving: boolean;
}) {
  const machineProfiles = profilesForMachine(profiles, draft.machineId);
  // The full profile, with its numbers. The query's ProfileOption carries only
  // identity — the charge targets live in the authored configuration.
  const configuredProfile = profileById(M10_CONFIG, draft.machineBatchProfileId);
  const selectedMachine = machines.find((m) => m.id === draft.machineId) ?? null;
  const selectedProfile =
    machineProfiles.find((p) => p.id === draft.machineBatchProfileId) ?? null;
  const availability = selectedMachine
    ? planningAvailability(selectedMachine, selectedProfile, machineProfiles)
    : ({ available: false, reason: "NO_PROFILE_SELECTED", message: "Choose a machine to plan this roast." } as const);

  // Derived from whatever is currently typed, so the window tracks the boxes.
  const drying = parseRange(draft.drying);
  const maillard = parseRange(draft.maillard);
  const firstCrack =
    drying && maillard ? addClockRanges(drying, maillard) : undefined;

  return (
    // min-h-0 is what lets the scroll area actually shrink inside a flex
    // column; without it the body refuses to be smaller than its content and
    // the dialog grows past the viewport again.
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {/* No batch chip here: the dialog header two lines up already shows it,
          and two identical yellow chips read as two different batches. */}
      <div className="rule-b px-6 py-3 sm:px-8">
        <span className="text-12 text-muted">
          {lotName}
          {configuredProfile
            ? ` · ${configuredProfile.nominalBatchSizeG} g on ${configuredProfile.machineId}`
            : " · no batch profile chosen yet"}
        </span>
      </div>

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          First charge
        </span>
        <div className="flex flex-wrap gap-2">
          {BIASES.map((value) => {
            const on = draft.chargeBias === value;
            const target = configuredProfile?.charge[value].value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={on}
                // A DECISION, not a property of the coffee. The temperature
                // beside it comes from the SELECTED PROFILE, so the same choice
                // reads differently at 600 g and at 1000 g — which is the whole
                // reason the bias and the number are separate things.
                onClick={() =>
                  onChange({
                    ...draft,
                    chargeBias: value,
                    chargeTempC: target ? String(target.value) : "",
                  })
                }
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {BIAS_LABEL[value]}
                {target ? ` · ${target.value}°` : ""}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col">
        <div className="grid grid-cols-[1fr_auto] items-baseline gap-4 px-6 pt-4 pb-2 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Expected milestones
          </span>
          {/* The cup goal's bands are authored constants with no source. Say
              so rather than letting them read as a measured target. */}
          <span className="font-mono text-11 text-brass">
            starting estimate · heuristic
          </span>
        </div>

        <div className="grid grid-cols-[1fr_220px] gap-4 rule-b-ink px-6 pb-2 sm:px-8">
          <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
            Phase
          </span>
          <span className="text-right text-9 font-semibold tracking-caps-md uppercase text-muted">
            Expected
          </span>
        </div>

        <PhaseRow
          label="Charge"
          unit="°C"
          value={draft.chargeTempC}
          onChange={(next) => onChange({ ...draft, chargeTempC: next })}
        />
        <PhaseRow
          label="Drying"
          unit="min"
          value={draft.drying}
          onChange={(next) => onChange({ ...draft, drying: next })}
        />
        <PhaseRow
          label="Maillard"
          unit="min"
          value={draft.maillard}
          onChange={(next) => onChange({ ...draft, maillard: next })}
        />
        <PhaseRow
          label="First crack (projected)"
          unit="min"
          value={firstCrack ? formatRange(firstCrack) : EMPTY}
        />
        <PhaseRow
          label="Development"
          unit="min"
          value={draft.development}
          onChange={(next) => onChange({ ...draft, development: next })}
        />
        {/* Editable. The per-goal value is a recommendation the cup goal seeds,
            not a derived quantity — unlike first crack, which really is drying
            + Maillard and would be a lie to let anyone type into. */}
        <PhaseRow
          label="ΔBT"
          unit="°C"
          value={draft.deltaBtC}
          onChange={(next) => onChange({ ...draft, deltaBtC: next })}
        />
        {deltaBtEvidence ? (
          <DeltaBtEvidence
            evidence={deltaBtEvidence}
            onAdopt={(range) =>
              onChange({
                ...draft,
                deltaBtC: `${range.low.toFixed(1)}–${range.high.toFixed(1)}`,
              })
            }
          />
        ) : null}
      </div>

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Machine and batch size
        </span>
        <div className="flex flex-wrap gap-2">
          {machines.map((machine) => {
            const on = draft.machineId === machine.id;
            return (
              <button
                key={machine.id}
                type="button"
                aria-pressed={on}
                // Changing machine drops the profile and every number decided
                // against it. Nothing on screen looks wrong when a stale
                // resolved plan survives, which is exactly why it must not.
                onClick={() => onChange(selectMachine(draft, machine.id))}
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {machine.name}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          {machineProfiles.map((profile) => {
            const on = draft.machineBatchProfileId === profile.id;
            return (
              <button
                key={profile.id}
                type="button"
                aria-pressed={on}
                aria-label={`${profile.nominalBatchSizeG} g`}
                // Choosing a profile clears everything decided against the old one,
                // then fills the draft from the new one's own numbers.
                onClick={() => {
                  const cleared = selectProfile(draft, profile.id, profiles);
                  const configured = profileById(M10_CONFIG, profile.id);
                  onChange(configured ? withProfileDefaults(cleared, configured) : cleared);
                }}
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {profile.nominalBatchSizeG} g
              </button>
            );
          })}
        </div>
        {availability.available ? null : (
          // Three situations, three different fixes — author a profile, choose
          // one, or configure a rule. One flat "unavailable" would make a
          // perfectly usable machine look broken.
          <p className="text-10 text-muted">{availability.message}</p>
        )}
      </div>

      <div className="flex flex-col gap-2.5 rule-b-ink px-6 py-4 sm:px-8">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Cup goal
        </span>
        <div className="flex flex-wrap gap-2">
          {CUP_GOALS.map((goal) => {
            const on = draft.cupGoal === goal;
            return (
              <button
                key={goal}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    ...draft,
                    cupGoal: goal,
                    maillard: formatRange(
                      toRange(CUP_GOAL_META[goal].maillardRange),
                    ),
                    development: formatRange(
                      toRange(CUP_GOAL_META[goal].developmentRange),
                    ),
                    deltaBtC: formatRange(
                      toRange(CUP_GOAL_META[goal].deltaBtRange),
                    ),
                  })
                }
                className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-lg uppercase whitespace-nowrap ${
                  on ? "bg-ink text-paper" : "bg-transparent"
                }`}
              >
                {CUP_GOAL_META[goal].label}
              </button>
            );
          })}
        </div>
      </div>

      {references.length > 0 ? (
        <div className="flex flex-col">
          <div className="px-6 pt-4 pb-2.5 sm:px-8">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Or copy a past roast
            </span>
          </div>
          {references.map((reference) => {
            const on = draft.referenceRoastId === reference.id;
            return (
              <button
                key={reference.id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  onChange({
                    ...draft,
                    referenceRoastId: on ? null : reference.id,
                  })
                }
                className={`grid cursor-pointer grid-cols-[14px_40px_1fr_auto] items-center gap-3.5 rule-t px-6 py-3 text-left hover:bg-surface sm:px-8 ${
                  on ? "bg-surface" : ""
                }`}
              >
                <span
                  className={`block h-3 w-3 rule-ink ${on ? "bg-ink" : ""}`}
                />
                <span className="font-mono text-12 text-muted">
                  {reference.batch}
                </span>
                <span className="flex flex-col gap-1">
                  <span className="text-14 font-semibold">
                    {reference.lotName}
                  </span>
                  <span className="font-mono text-11 text-muted">
                    {reference.actuals}
                  </span>
                </span>
                <span className="border border-brass px-2.5 py-1.25 text-9 font-semibold tracking-label-md uppercase whitespace-nowrap text-brass">
                  Reference
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      </div>

      {/* One row, pinned. `flex-nowrap` with a wider dialog rather than letting
          Save wrap onto its own line, which made the primary action look like
          an afterthought below the secondary ones. */}
      <div className="flex flex-nowrap items-center gap-2 rule-t-heavy px-6 py-4 sm:px-8">
        <button
          type="button"
          onClick={onBack}
          className="shrink-0 cursor-pointer rule-soft bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-muted"
        >
          ← Bean
        </button>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onSkip}
          disabled={saving}
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase disabled:opacity-50"
        >
          Skip the plan
        </button>
        <button
          type="button"
          onClick={onRunSheet}
          className="shrink-0 cursor-pointer rule-ink bg-transparent px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase"
        >
          Run sheet
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="shrink-0 cursor-pointer bg-ink px-4 py-3.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-paper disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save plan →"}
        </button>
      </div>
    </div>
  );
}

/**
 * One row of the phase table. A row without `onChange` is derived and renders
 * as muted text rather than a disabled input — a greyed-out box invites a click
 * that will never do anything.
 */
function PhaseRow({
  label,
  unit,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  value: string;
  onChange?: (next: string) => void;
}) {
  const body = onChange ? (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      className="w-full rule-b-ink bg-transparent py-1.5 text-right font-mono text-17 outline-none"
    />
  ) : (
    <span className="py-1.5 text-right font-mono text-17 text-muted">
      {value}
    </span>
  );

  return (
    <div className="grid grid-cols-[1fr_220px] items-center gap-4 rule-b px-6 py-2.25 sm:px-8">
      <span className="text-15 font-semibold tracking-slight">
        {label}{" "}
        <span className="text-9 font-semibold tracking-label-lg uppercase text-faint">
          {unit}
        </span>
      </span>
      {body}
    </div>
  );
}
