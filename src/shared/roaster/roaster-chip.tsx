import { ChipSelect } from "../ui/poster/chip-select";
import { useCurrentRoaster } from "./current-roaster";

/** Picks the roaster a screen is about. The pick is remembered for the next screen that asks. */
export function RoasterChip({ value, onPick }: { value?: string; onPick?: (roasterId: string) => void }) {
  const { roasters, current, select } = useCurrentRoaster();
  if (roasters.state !== "ready" || roasters.data.length === 0) return null;
  const shown = value ?? current?.id ?? "";
  return (
    <ChipSelect
      label="Roaster"
      value={shown}
      picked
      options={roasters.data.map((roaster) => [roaster.id, roaster.name] as const)}
      onChange={(roasterId) => { select(roasterId); onPick?.(roasterId); }}
    />
  );
}
