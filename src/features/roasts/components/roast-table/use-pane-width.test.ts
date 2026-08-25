import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePaneWidth, DEFAULT_PANE_WIDTH } from "./use-pane-width";

/**
 * The divider's clamping.
 *
 * jsdom reports every element as 0×0, so the container width is unknowable
 * here and the hook falls back to its absolute backstop. That is the behaviour
 * worth pinning anyway — a stored value must survive a render that happens
 * before the container can be measured.
 */
describe("pane width", () => {
  it("opens at the design's width", () => {
    window.localStorage.clear();
    const { result } = renderHook(() => usePaneWidth());
    expect(result.current.width).toBe(DEFAULT_PANE_WIDTH);
  });

  it("steps without losing presses to a stale closure", () => {
    window.localStorage.clear();
    const { result } = renderHook(() => usePaneWidth());
    const press = () =>
      act(() => {
        result.current.handleProps.onKeyDown({
          key: "ArrowLeft",
          shiftKey: false,
          preventDefault: () => undefined,
        } as never);
      });

    // Three presses must move three steps. Holding an arrow key fires faster
    // than React re-renders, and a handler closing over `width` applied the
    // same step every time — twenty presses of input, one press of movement.
    press();
    press();
    press();
    expect(result.current.width).toBe(DEFAULT_PANE_WIDTH + 48);
  });

  it("goes far wider than the old 760px ceiling", () => {
    window.localStorage.clear();
    const { result } = renderHook(() => usePaneWidth());
    for (let i = 0; i < 40; i += 1) {
      act(() => {
        result.current.handleProps.onKeyDown({
          key: "ArrowLeft",
          shiftKey: true,
          preventDefault: () => undefined,
        } as never);
      });
    }
    expect(result.current.width).toBeGreaterThan(1200);
  });

  it("snaps home on reset", () => {
    window.localStorage.clear();
    const { result } = renderHook(() => usePaneWidth());
    act(() => {
      result.current.handleProps.onKeyDown({
        key: "ArrowLeft",
        shiftKey: true,
        preventDefault: () => undefined,
      } as never);
    });
    act(() => result.current.reset());
    expect(result.current.width).toBe(DEFAULT_PANE_WIDTH);
  });

  it("restores a stored width and persists a new one", () => {
    window.localStorage.setItem("roast-log:pane-width", "880");
    const { result } = renderHook(() => usePaneWidth());
    expect(result.current.width).toBe(880);

    act(() => result.current.reset());
    expect(window.localStorage.getItem("roast-log:pane-width")).toBe(
      String(DEFAULT_PANE_WIDTH),
    );
  });

  it("refuses a width that would leave no table", () => {
    window.localStorage.clear();
    const { result } = renderHook(() => usePaneWidth());
    for (let i = 0; i < 200; i += 1) {
      act(() => {
        result.current.handleProps.onKeyDown({
          key: "ArrowRight",
          shiftKey: true,
          preventDefault: () => undefined,
        } as never);
      });
    }
    expect(result.current.width).toBe(320);
  });
});

/**
 * Dragging, which is how anyone actually resizes the pane.
 *
 * The hook talks to the DOM here — a container to measure from and a handle to
 * capture the pointer — so both are faked. jsdom would report 0×0 otherwise
 * and every drag would clamp to the minimum, hiding what these pin down.
 */
describe("dragging the divider", () => {
  /** Drags the divider so the pane ends up `to` pixels wide, and returns the hook. */
  function drag(to: number) {
    const { result } = renderHook(() => usePaneWidth());

    const container = document.createElement("div");
    // Right edge at 1200 with 1200 to share: wide enough that a mid-range
    // width is not clamped, so a stored value is unambiguous.
    container.getBoundingClientRect = () =>
      ({ right: 1200, width: 1200, left: 0 }) as DOMRect;
    (result.current.containerRef as { current: HTMLElement | null }).current =
      container;

    type Listener = (event: PointerEvent) => void;
    const noop: Listener = () => undefined;
    let onMove: Listener = noop;
    let onUp: Listener = noop;
    const handle = {
      setPointerCapture: () => undefined,
      releasePointerCapture: () => undefined,
      addEventListener: (type: string, fn: Listener) => {
        if (type === "pointermove") onMove = fn;
        else if (type === "pointerup") onUp = fn;
      },
      removeEventListener: () => undefined,
    };

    act(() => {
      result.current.handleProps.onPointerDown({
        preventDefault: () => undefined,
        currentTarget: handle,
        pointerId: 1,
      } as never);
    });
    // Two moves, because one is not a drag and the second is what exposed the
    // bug below: by then the hook already has an update in flight.
    act(() => onMove({ clientX: 1200 - to - 40 } as never));
    act(() => onMove({ clientX: 1200 - to } as never));
    act(() => onUp({ clientX: 1200 - to, pointerId: 1 } as never));

    return result;
  }

  it("stores the width the drag settled on", () => {
    window.localStorage.clear();
    const result = drag(600);

    expect(result.current.width).toBe(600);
    // The whole point of the divider: a refresh must reopen at 600, not at the
    // minimum. This stored "0" before — `persist` read its updater's result on
    // the next line, but React defers the updater once an update is already
    // queued, so every real drag wrote a zero that reload floored to 320.
    expect(window.localStorage.getItem("roast-log:pane-width")).toBe("600");
  });

  it("steps from the dragged width, not from the last stored one", () => {
    window.localStorage.clear();
    const result = drag(600);

    act(() => {
      result.current.handleProps.onKeyDown({
        key: "ArrowLeft",
        shiftKey: false,
        preventDefault: () => undefined,
      } as never);
    });

    expect(result.current.width).toBe(616);
    expect(window.localStorage.getItem("roast-log:pane-width")).toBe("616");
  });
});

describe("a stored value that cannot be trusted", () => {
  it("ignores the 0 the old persist bug left behind", () => {
    window.localStorage.setItem("roast-log:pane-width", "0");
    const { result } = renderHook(() => usePaneWidth());
    // Not 320. Clamping a poisoned 0 up to the minimum would look like a
    // deliberate choice the person never made.
    expect(result.current.width).toBe(DEFAULT_PANE_WIDTH);
  });

  it("ignores junk", () => {
    window.localStorage.setItem("roast-log:pane-width", "wide please");
    const { result } = renderHook(() => usePaneWidth());
    expect(result.current.width).toBe(DEFAULT_PANE_WIDTH);
  });
});
