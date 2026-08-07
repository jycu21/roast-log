import { useState } from "react";
import {
  useCreateRoaster,
  useDeleteRoaster,
  useRoasters,
  useUpdateRoaster,
} from "../hooks/use-roasters";
import { PageHeader } from "../../../shared/ui/page-header";
import { EmptyState, RoutePending } from "../../../shared/ui/route-states";
import { AppErrorBoundary } from "../../../shared/errors/app-error-boundary";
import { formatBatch } from "../../../shared/lib/format";
import { onSaved } from "../../../shared/lib/on-saved";

/**
 * Ported from the design's roasters page.
 *
 * Two changes forced by real data, both deliberate:
 *
 *   1. Inline edits commit on blur, not on keystroke. The canvas mutated local
 *      state; a mutation per keypress is not a thing to ship.
 *   2. Delete surfaces the API's rejection. The canvas hid the button when a
 *      machine was in use; the API is still the authority, and it says no with
 *      a message worth showing.
 *
 * The five-column grid collapses to a stacked card under `sm` — 300px of type
 * column does not exist on a 390px phone.
 */

const GRID =
  "grid grid-cols-[1fr_auto] gap-4 sm:grid-cols-[1fr_300px_90px_120px_96px] sm:gap-4";

export function RoasterTable() {
  const { data, loading, error } = useRoasters();
  const [updateRoaster] = useUpdateRoaster();
  const [deleteRoaster, deleteState] = useDeleteRoaster();

  if (loading && !data) return <RoutePending />;
  if (error) return <AppErrorBoundary error={error} />;

  const roasters = data?.roasters ?? [];

  return (
    <div>
      <PageHeader eyebrow="Machines · status" title="Roasters">
        <span className="font-mono text-12 text-muted">
          retired machines stay on old roasts
        </span>
      </PageHeader>

      <div
        className={`${GRID} hidden rule-b-ink px-10 py-2.5 text-9 font-semibold tracking-caps-md uppercase text-muted sm:grid`}
      >
        <span>Name</span>
        <span>Type</span>
        <span className="text-right">Roasts</span>
        <span className="text-right">Status</span>
        <span className="text-right">Remove</span>
      </div>

      {roasters.length === 0 ? (
        <EmptyState>No machines yet. Add the one you roast on.</EmptyState>
      ) : null}

      {roasters.map((roaster) => (
        <div
          key={roaster.id}
          className={`${GRID} items-center rule-b-hair px-6 py-3.5 sm:px-10`}
        >
          <CommitOnBlurInput
            value={roaster.name}
            className="text-17 font-semibold"
            onCommit={(name) =>
              void updateRoaster({
                variables: { id: roaster.id, input: { name } },
              })
            }
          />

          <CommitOnBlurInput
            value={roaster.type}
            placeholder="Drum"
            className="text-13"
            onCommit={(type) =>
              void updateRoaster({
                variables: {
                  id: roaster.id,
                  input: { name: roaster.name, type },
                },
              })
            }
          />

          {/* Plain text, not a link: the design has no per-machine page. */}
          <span className="font-mono text-14 sm:text-right">
            {formatBatch(roaster.roastCount)}
          </span>

          <span className="flex sm:justify-end">
            <button
              type="button"
              onClick={() =>
                void updateRoaster({
                  variables: {
                    id: roaster.id,
                    input: { name: roaster.name, active: !roaster.active },
                  },
                })
              }
              className={`cursor-pointer rule-ink px-3.5 py-2 text-10 font-semibold tracking-label-md uppercase ${
                roaster.active ? "bg-ink text-paper" : "bg-transparent text-muted"
              }`}
            >
              {roaster.active ? "Active" : "Retired"}
            </button>
          </span>

          <span className="flex sm:justify-end">
            {roaster.roastCount === 0 ? (
              <button
                type="button"
                disabled={deleteState.loading}
                onClick={() =>
                  void deleteRoaster({ variables: { id: roaster.id } })
                }
                className="cursor-pointer rule-soft px-3 py-2 text-10 font-semibold tracking-label-md uppercase text-muted hover:border-ink hover:text-ink disabled:opacity-50"
              >
                Delete
              </button>
            ) : (
              <span className="font-mono text-10 text-dim">in use</span>
            )}
          </span>
        </div>
      ))}

      {deleteState.error ? (
        <p className="rule-b-hair bg-signal px-6 py-3 font-mono text-12 text-signal-ink sm:px-10">
          {deleteState.error.message}
        </p>
      ) : null}

      <NewRoasterRow />
    </div>
  );
}

function NewRoasterRow() {
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [createRoaster, { loading, error }] = useCreateRoaster();

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSaved(
      createRoaster({
        variables: { input: { name: trimmed, type: type.trim() || "—" } },
      }),
      () => {
        setName("");
        setType("");
      },
    );
  };

  return (
    <form
      aria-label="New roaster"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className={`${GRID} items-end bg-surface px-6 pt-5.5 pb-7.5 sm:px-10`}
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          New roaster
        </span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Kaleido M6"
          className="w-full rule-b-ink bg-transparent py-1.5 text-17 font-semibold outline-none"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="text-9 font-semibold tracking-caps-md uppercase text-muted">
          Type
        </span>
        <input
          value={type}
          onChange={(event) => setType(event.target.value)}
          placeholder="Drum"
          className="w-full rule-b-ink bg-transparent py-1.5 text-13 outline-none"
        />
      </label>

      <span className="hidden sm:block" />
      <span className="hidden sm:block" />

      <button
        type="submit"
        disabled={loading || !name.trim()}
        className="col-span-2 cursor-pointer bg-ink py-3.5 text-10 font-semibold tracking-label-md uppercase text-paper hover:bg-brass disabled:opacity-40 sm:col-span-1"
      >
        Add
      </button>

      {error ? (
        <p className="col-span-2 font-mono text-12 text-status-resting sm:col-span-5">
          {error.message}
        </p>
      ) : null}
    </form>
  );
}

/**
 * Text input that reports upward when the user leaves the field, and only if
 * the value actually changed. Keeps the field responsive while typing without
 * firing a mutation per keystroke.
 */
function CommitOnBlurInput({
  value,
  onCommit,
  className = "",
  placeholder,
}: {
  value: string;
  onCommit: (value: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  // While the field is not focused the server is the source of truth, so a
  // value that changed elsewhere shows up here rather than being pinned to a
  // stale local draft.
  const shown = focused ? draft : value;

  return (
    <input
      value={shown}
      placeholder={placeholder}
      onFocus={() => {
        setDraft(value);
        setFocused(true);
      }}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        setFocused(false);
        const next = draft.trim();
        if (next && next !== value) onCommit(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
      className={`w-full rule-b-soft bg-transparent py-1.5 outline-none focus:border-ink ${className}`}
    />
  );
}
