import { describe, expect, it } from "vitest";
import { CHAR_WIDTH, pickTicks } from "./chart-ticks";

const spans = (labels: string[], ticks: ReturnType<typeof pickTicks>) =>
  ticks.map((t): [number, number] => [t.x - (labels[t.index]!.length * CHAR_WIDTH) / 2, t.x + (labels[t.index]!.length * CHAR_WIDTH) / 2]);

describe("chart labels", () => {
  it("leaves out labels that would touch, keeps the key steps, and stays inside the chart", () => {
    const labels = ["Charge", "TP", ...Array.from({ length: 24 }, (_, i) => `${135 + i * 3}°`), "FC", "FC+1:04", "Drop"];
    const xs = labels.map((_, i) => 14 + i * (340 / (labels.length - 1)));
    // On a phone, Charge and Drop come first. TP and FC sit too close to them to fit as well.
    const key = [0, labels.length - 1, labels.length - 3, 1];
    const ticks = pickTicks(labels, xs, 368, key);
    const shown = ticks.map((t) => t.index);
    expect(shown).toContain(0);
    expect(shown).toContain(labels.length - 1);
    expect(shown.length).toBeLessThan(labels.length);
    const boxes = spans(labels, ticks);
    boxes.forEach(([from, to], i) => {
      expect(from).toBeGreaterThanOrEqual(0);
      expect(to).toBeLessThanOrEqual(368);
      if (i > 0) expect(from).toBeGreaterThan(boxes[i - 1]![1]);
    });
  });

  it("shows every label on a wide chart", () => {
    const labels = ["Charge", "TP", "150°", "FC", "FC+1:04", "Drop"];
    const xs = labels.map((_, i) => 14 + i * 140);
    expect(pickTicks(labels, xs, 728, [0]).map((t) => t.index)).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
