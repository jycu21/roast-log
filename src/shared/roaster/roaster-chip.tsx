import { ChipSelect } from "../ui/poster/chip-select";
import { useCurrentRoaster } from "./current-roaster";

/** A table filter only. Recording and planning remember their own machine. */
export function RoasterChip({ value, onPick }: { value: string | null; onPick: (roasterId: string | null) => void }) {
  const { roasters } = useCurrentRoaster();
  if (roasters.state !== "ready" || roasters.data.length === 0) return null;
  return (
    <ChipSelect
      label="Roaster"
      value={value ?? ""}
      options={[["", "All"], ...roasters.data.map((roaster) => [roaster.id, roaster.name] as const)]}
      onChange={(id) => onPick(id || null)}
    />
  );
}
