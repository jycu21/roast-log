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
