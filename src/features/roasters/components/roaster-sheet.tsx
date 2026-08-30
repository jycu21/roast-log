import { useState } from "react";
import { Modal, ModalHeader } from "../../../shared/ui/modal";
import type { Machine } from "../../../shared/api/contracts";

/**
 * Adding, editing, retiring and deleting one machine.
 *
 * The same sheet for both acts, because they are the same fields — a new
 * machine is an empty one. What differs is what the catalogue will let you do
 * to it, and all of that is decided by facts the server already sent:
 *
 * - RETIRING is always available. A retired machine stays on the roasts it ran
 *   and stops being offered for new ones; it is the honest end of a machine's
 *   working life, and it is not a delete.
 * - DELETING is only offered for an unconfigured machine that never ran a
 *   roast. Authored configuration and roast history are both durable; retiring
 *   keeps either relationship intact. The database remains authoritative.
 * - The AUTHORED fields — capacity, heating traits, control channels, sensors,
 *   the first-roast heuristic — are not here. They are claims about how a
 *   machine behaves that this app plans against, and a text box is not evidence.
 *   A machine added here logs roasts and does not plan.
 */
export function RoasterSheet({
  roaster,
  onDismiss,
  onSave,
  onDelete,
}: {
  /** Absent when adding. */
  roaster?: Machine;
  onDismiss: () => void;
  onSave: (input: { name: string; typeText: string | null; active: boolean }) => Promise<unknown>;
  onDelete?: () => Promise<unknown>;
}) {
  const [name, setName] = useState(roaster?.name ?? "");
  const [typeText, setTypeText] = useState(
    roaster?.legacyTypeText ?? roaster?.model ?? "",
  );
  const [active, setActive] = useState(roaster?.active ?? true);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const ownsAuthoredConfiguration = roaster !== undefined && (
    roaster.nominalCapacityMinG > 0 ||
    roaster.nominalCapacityMaxG > 0 ||
    roaster.heatingTraits.length > 0 ||
    roaster.controlChannels.length > 0 ||
    roaster.sensors.length > 0 ||
    roaster.firstRoastHeuristicId !== null
  );
  const deletable = roaster !== undefined &&
    roaster.roastCount === 0 &&
    !ownsAuthoredConfiguration;

  const run = (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    void work()
      .then(() => onDismiss())
      .catch((reason: unknown) =>
        setFailure(
          reason instanceof Error ? reason.message : "The roaster could not be saved.",
        ),
      )
      .finally(() => setBusy(false));
  };

  // The modal keeps the lot sheet's width, because it is the same kind of
  // surface: the form where a durable record is maintained. It also keeps the
  // footer on one row — hint, then three actions — rather than wrapping the
  // buttons under themselves.
  return (
    <Modal onDismiss={onDismiss} labelledBy="roaster-sheet-title">
      <ModalHeader
        eyebrow="Machine"
        // The title names the ACT, not the machine — its name is the first
        // field, an edit away from changing.
        title={roaster ? "Edit roaster" : "New roaster"}
        titleId="roaster-sheet-title"
        onDismiss={onDismiss}
        dismissLabel="Close"
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() === "") return;
          run(() =>
            onSave({
              name: name.trim(),
              typeText: typeText.trim() === "" ? null : typeText.trim(),
              active,
            }),
          );
        }}
        className="flex flex-col"
      >
        <div className="flex flex-col gap-5 rule-b-ink px-6 py-6 sm:px-8">
          <label className="flex flex-col gap-1.5">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Name
            </span>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Kaleido M2"
              className="w-full rule-b-ink bg-transparent py-2 text-20 font-semibold outline-none"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Type
              <span className="ml-1.5 text-faint">how it heats, in your words</span>
            </span>
            <input
              value={typeText}
              onChange={(event) => setTypeText(event.target.value)}
              placeholder="Sample roaster"
              className="w-full rule-b-ink bg-transparent py-2 text-17 outline-none"
            />
          </label>

          {/* Only when editing. A machine you are adding now is one you have
              now, and the create route has no opinion to express about status —
              retiring it is one click away once it exists. */}
          {roaster ? (
          <fieldset className="flex flex-col gap-2.5 border-0 p-0">
            <legend className="text-9 font-semibold tracking-caps-md uppercase text-muted">
              Status
            </legend>
            <div className="flex gap-2.5">
              {[
                { label: "Active", value: true },
                { label: "Retired", value: false },
              ].map((choice) => (
                <button
                  key={choice.label}
                  type="button"
                  aria-pressed={active === choice.value}
                  onClick={() => setActive(choice.value)}
                  className={`w-[104px] cursor-pointer rule-ink py-2.5 text-center text-10 font-semibold tracking-label-md indent-[0.06em] uppercase ${
                    active === choice.value
                      ? "bg-ink text-paper"
                      : "bg-transparent text-muted hover:bg-hover hover:text-ink"
                  }`}
                >
                  {choice.label}
                </button>
              ))}
            </div>
            <span className="font-mono text-11 text-muted">
              {active
                ? "Offered for new roasts."
                : "Stays on the roasts it ran; not offered for new ones."}
            </span>
          </fieldset>
          ) : null}

          {failure ? (
            <span className="font-mono text-11 text-status-resting">{failure}</span>
          ) : null}
        </div>

        {/* Destructive action hard left, the way it is everywhere else, so a
            thumb reaching for Save cannot find it. The hint between them says
            why the left-hand side looks the way it does. */}
        <div className="flex flex-col gap-3.5 rule-t-heavy px-6 pt-4.5 pb-5 sm:flex-row sm:items-center sm:gap-3.5 sm:px-8">
          {deletable && onDelete ? (
            confirmingDelete ? (
              <button
                type="button"
                onClick={() => run(onDelete)}
                className="h-12 cursor-pointer rule-ink bg-flag px-5.5 text-11 font-semibold tracking-label-md whitespace-nowrap text-paper uppercase"
              >
                Delete for good
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="h-12 cursor-pointer rule-soft bg-transparent px-5.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-muted hover:border-ink hover:text-ink"
              >
                Delete
              </button>
            )
          ) : null}

          <span className="font-mono text-11 text-muted sm:mr-auto">
            {roaster === undefined
              ? "It logs roasts. Plans come from authored machines."
              : confirmingDelete
                ? "This cannot be undone."
                : deletable
                  ? "Never ran a roast, so it can still be deleted."
                  : roaster.roastCount > 0
                    ? `Ran ${roaster.roastCount} roasts — retire it instead of deleting it.`
                    : "Owns authored machine configuration — retire it instead of deleting it."}
          </span>

          <div className="flex flex-wrap justify-end gap-2.5">
            <button
              type="button"
              onClick={onDismiss}
              className="h-12 cursor-pointer rule-ink bg-transparent px-5.5 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || name.trim() === ""}
              className="h-12 cursor-pointer bg-ink px-6 text-11 font-semibold tracking-label-md whitespace-nowrap uppercase text-paper hover:bg-brown-dark disabled:opacity-40"
            >
              {busy ? "Saving…" : roaster ? "Save changes" : "Add roaster"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
