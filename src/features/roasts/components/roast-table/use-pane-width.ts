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
 */

const STORAGE_KEY = "roast-log:pane-width";
export const DEFAULT_PANE_WIDTH = 460;
const MIN_WIDTH = 360;
const MAX_WIDTH = 760;
/** One press of an arrow key. Shift multiplies it — see onKeyDown below. */
const KEY_STEP = 16;

const clamp = (value: number) =>
  Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));

function readStored(): number {
  if (typeof window === "undefined") return DEFAULT_PANE_WIDTH;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const parsed = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? clamp(parsed) : DEFAULT_PANE_WIDTH;
}

export function usePaneWidth() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(readStored);

  const persist = useCallback((next: number) => {
    setWidth(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Private browsing, quota, a blocked origin — none of which should stop
      // the drag from working for the rest of the session.
    }
  }, []);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const container = containerRef.current;
      if (!container) return;

      event.preventDefault();
      const handle = event.currentTarget;
      // Capture so the drag survives the pointer leaving the 8px handle, which
      // it will immediately.
      handle.setPointerCapture(event.pointerId);

      const right = container.getBoundingClientRect().right;

      const onMove = (move: PointerEvent) =>
        setWidth(clamp(right - move.clientX));

      const onUp = (up: PointerEvent) => {
        handle.releasePointerCapture(up.pointerId);
        handle.removeEventListener("pointermove", onMove);
        handle.removeEventListener("pointerup", onUp);
        persist(clamp(right - up.clientX));
      };

      handle.addEventListener("pointermove", onMove);
      handle.addEventListener("pointerup", onUp);
    },
    [persist],
  );

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const step = event.shiftKey ? KEY_STEP * 4 : KEY_STEP;
      // Left widens the pane, because the pane is on the right — dragging the
      // divider left makes it bigger.
      if (event.key === "ArrowLeft") persist(clamp(width + step));
      else if (event.key === "ArrowRight") persist(clamp(width - step));
      else if (event.key === "Home") persist(DEFAULT_PANE_WIDTH);
      else return;
      event.preventDefault();
    },
    [persist, width],
  );

  return {
    containerRef,
    width,
    /** Double-click the divider to snap back to the design's 460px. */
    reset: () => persist(DEFAULT_PANE_WIDTH),
    handleProps: {
      role: "separator" as const,
      "aria-label": "Resize the roast pane",
      "aria-orientation": "vertical" as const,
      "aria-valuenow": width,
      "aria-valuemin": MIN_WIDTH,
      "aria-valuemax": MAX_WIDTH,
      tabIndex: 0,
      onPointerDown,
      onKeyDown,
    },
  };
}
