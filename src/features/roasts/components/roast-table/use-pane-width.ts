import { useCallback, useRef, useState } from "react";

/**
 * Draggable width for the selected-roast pane.
 *
 * The design fixes it at 460px, which is right for the canvas but wrong for a
 * real monitor — the metrics grid and the batch comparison both want more room
 * on a wide screen and less on a laptop. The default stays 460 so an untouched
 * install matches the design exactly.
 *
 * Width is measured from the container's right edge rather than tracked as a
 * delta, so the handle cannot drift away from the pointer during a fast drag.
 *
 * THE CEILING IS THE WINDOW, NOT A NUMBER. An earlier version capped this at
 * 760px, which is an opinion about how much roast detail someone wants to read
 * at once — and the wrong one on a 32" display. The only real constraint is
 * that the table stays usable, so the pane may grow until the log is down to
 * MIN_TABLE_WIDTH and no further. On a narrow window that lands near the old
 * cap anyway; on a wide one it does not get in the way.
 */

const STORAGE_KEY = "roast-log:pane-width";
export const DEFAULT_PANE_WIDTH = 460;
const MIN_WIDTH = 320;
/** What the roast table needs to still be worth looking at. */
const MIN_TABLE_WIDTH = 420;
/** Only a backstop for a stored value read before the container is measured. */
const ABSOLUTE_MAX = 2400;
/** One press of an arrow key. Shift multiplies it — see onKeyDown below. */
const KEY_STEP = 16;

/**
 * `available` is the container width when it is known. It is not during the
 * first render — the ref has not attached yet — so the stored value is clamped
 * against the absolute backstop and re-clamped properly on the first drag.
 */
const clamp = (value: number, available?: number) => {
  const ceiling =
    available === undefined
      ? ABSOLUTE_MAX
      : Math.max(MIN_WIDTH, available - MIN_TABLE_WIDTH);
  return Math.min(ceiling, Math.max(MIN_WIDTH, Math.round(value)));
};

function readStored(): number {
  if (typeof window === "undefined") return DEFAULT_PANE_WIDTH;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const parsed = raw === null ? Number.NaN : Number(raw);
  // Anything under the minimum is not a width this hook ever wrote — writes go
  // through `clamp`. It is either hand-edited or a leftover 0 from the version
  // that persisted before its updater had run, so fall back to the default
  // rather than clamping garbage up into a real-looking 320.
  if (!Number.isFinite(parsed) || parsed < MIN_WIDTH) return DEFAULT_PANE_WIDTH;
  return clamp(parsed);
}

export function usePaneWidth() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(readStored);

  /**
   * The live width, mirrored outside React.
   *
   * THIS REF IS THE SOURCE OF TRUTH FOR WRITES, NOT THE STATE. An earlier
   * version read the current width by way of a `setWidth` updater and grabbed
   * its result from a local variable on the next line. That only works while
   * React happens to run the updater synchronously, which it does only as an
   * eager bail-out check when the hook has no update queued yet. A drag always
   * has one — `onMove` just fired — so on pointer-up the updater ran later,
   * during render, and the write went out with the variable still at its
   * initial 0. Every drag stored "0", and the next reload clamped that to the
   * 320px minimum: the pane appeared to forget the resize entirely.
   */
  const widthRef = useRef(width);

  /** The single place the width changes, so the ref can never drift. */
  const apply = useCallback((next: number) => {
    widthRef.current = next;
    setWidth(next);
  }, []);

  /**
   * Takes an updater rather than a value so keyboard stepping stays correct
   * under batching: holding an arrow key fires faster than React re-renders,
   * and a handler closing over `width` would apply the same stale step over
   * and over — one press worth of movement for twenty presses of input.
   */
  const persist = useCallback(
    (next: (current: number) => number) => {
      const settled = next(widthRef.current);
      apply(settled);
      try {
        window.localStorage.setItem(STORAGE_KEY, String(settled));
      } catch {
        // Private browsing, quota, a blocked origin — none of which should stop
        // the drag from working for the rest of the session.
      }
    },
    [apply],
  );

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const container = containerRef.current;
      if (!container) return;

      event.preventDefault();
      const handle = event.currentTarget;
      // Capture so the drag survives the pointer leaving the 8px handle, which
      // it will immediately.
      handle.setPointerCapture(event.pointerId);

      const box = container.getBoundingClientRect();
      const right = box.right;
      const available = box.width;

      const onMove = (move: PointerEvent) =>
        apply(clamp(right - move.clientX, available));

      const onUp = (up: PointerEvent) => {
        handle.releasePointerCapture(up.pointerId);
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        persist(() => clamp(right - up.clientX, available));
      };

      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
    },
    [apply, persist],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
      const available = containerRef.current?.getBoundingClientRect().width;
      // Left widens the pane, because the pane is on the right — dragging the
      // divider left makes it bigger.
      if (event.key === "ArrowLeft") {
        persist((current) => clamp(current + step, available));
      } else if (event.key === "ArrowRight") {
        persist((current) => clamp(current - step, available));
      } else if (event.key === "Home") persist(() => DEFAULT_PANE_WIDTH);
      else return;
      event.preventDefault();
    },
    [persist],
  );

  return {
    containerRef,
    width,
    /** Double-click the divider to snap back to the design's 460px. */
    reset: () => persist(() => DEFAULT_PANE_WIDTH),
    handleProps: {
      role: "separator" as const,
      "aria-label": "Resize the roast pane",
      "aria-orientation": "vertical" as const,
      "aria-valuenow": width,
      "aria-valuemin": MIN_WIDTH,
      "aria-valuemax": ABSOLUTE_MAX,
      tabIndex: 0,
      onPointerDown,
      onKeyDown,
    },
  };
}
