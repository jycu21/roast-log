/** Roughly one character of the 12 px mono axis font. */
export const CHAR_WIDTH = 7.4;

export interface Tick {
  index: number;
  /** The label's centre, moved in so it stays inside the chart. */
  x: number;
}

/**
 * Which step labels to print under the chart so none of them touch. The
 * `first` steps (the selected one, Charge, TP, FC, Drop) are placed before
 * the others, which then fill the gaps from left to right.
 */
export const pickTicks = (labels: readonly string[], xs: readonly number[], width: number,
  first: readonly number[], gap = 10): Tick[] => {
  const taken: [number, number][] = [];
  const ticks: Tick[] = [];
  const order = [...new Set([...first, ...labels.map((_, i) => i)])];
  for (const index of order) {
    const label = labels[index];
    if (label === undefined) continue;
    const half = (label.length * CHAR_WIDTH) / 2;
    const x = Math.min(Math.max(xs[index]!, half), width - half);
    const from = x - half - gap / 2, to = x + half + gap / 2;
    if (taken.some(([a, b]) => from < b && a < to)) continue;
    taken.push([from, to]);
    ticks.push({ index, x });
  }
  return ticks.sort((a, b) => a.index - b.index);
};
