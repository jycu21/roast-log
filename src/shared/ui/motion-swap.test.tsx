import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";

import { MotionSwap } from "./motion-swap";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Harness() {
  const [value, setValue] = useState("Roast 03");
  return (
    <>
      <button type="button" onClick={() => setValue("Roast 04")}>
        Select next
      </button>
      <MotionSwap motionKey={value} variant="panel">
        <span>{value}</span>
      </MotionSwap>
    </>
  );
}

describe("MotionSwap", () => {
  it("keeps the old content for the exit beat, then replaces it in place", () => {
    vi.useFakeTimers();
    render(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: "Select next" }));
    expect(screen.getByText("Roast 03")).toBeInTheDocument();
    expect(document.querySelector('[data-motion-phase="out"]')).not.toBeNull();

    act(() => vi.advanceTimersByTime(90));
    expect(screen.getByText("Roast 04")).toBeInTheDocument();
    expect(document.querySelector('[data-motion-phase="in"]')).not.toBeNull();

    act(() => vi.advanceTimersByTime(160));
    expect(document.querySelector('[data-motion-phase="idle"]')).not.toBeNull();
  });

  it("replaces immediately when reduced motion is requested", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockReturnValue({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as MediaQueryList),
    );
    render(<Harness />);

    fireEvent.click(screen.getByRole("button", { name: "Select next" }));
    expect(screen.getByText("Roast 04")).toBeInTheDocument();
    expect(document.querySelector('[data-motion-phase="idle"]')).not.toBeNull();
  });
});
