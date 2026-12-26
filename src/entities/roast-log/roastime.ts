export interface CurveSample {
  seconds: number;
  ibts: number;
  probe: number;
  ibtsRor: number;
  probeRor: number;
  power: number;
  drum: number;
  fan: number;
}

const header = "Timeline,Index,Time,IBTS Temp,Bean Probe Temp,IBTS ROR,Bean Probe ROR,Power Setting,Drum Setting,Fan Setting";

/** RoasTime 4 exports a metadata block followed by a numeric, one-second timeline.
 * Milestone indexes in the metadata refer to the original, faster sample clock. */
export function parseRoasTime(csv: string): CurveSample[] | null {
  if (csv.length > 1_000_000) return null;
  const lines = csv.trim().split(/\r?\n/);
  const start = lines.findIndex(line => line.trim() === header);
  if (start < 0) return null;
  const samples: CurveSample[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.trim()) continue;
    const cells = line.split(",");
    const time = /^(\d{1,3}):([0-5]\d)$/.exec(cells[2] ?? "");
    const values = cells.slice(3);
    if (!time || values.length !== 7 || values.some(v => !v.trim() || !Number.isFinite(Number(v)) || Math.abs(Number(v)) > 10000)) return null;
    const seconds = Number(time[1]) * 60 + Number(time[2]);
    if (seconds !== samples.length) return null;
    const [ibts, probe, ibtsRor, probeRor, power, drum, fan] = values.map(Number) as
      [number, number, number, number, number, number, number];
    samples.push({ seconds, ibts, probe, ibtsRor, probeRor, power, drum, fan });
  }
  // Some exports pad drop with four zero readings. Stop at the last real sample.
  const last = samples.at(-1);
  if (last && last.ibts === 0 && last.probe === 0 && last.ibtsRor === 0 && last.probeRor === 0) samples.pop();
  return samples.length >= 2 && samples.every(s => s.ibts > 0 && s.probe > 0) ? samples : null;
}
