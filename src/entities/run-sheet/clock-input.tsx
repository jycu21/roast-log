import { useState } from "react";
import { formatClock, parseSheetTime } from "./run-sheet";
import { typedTime } from "./typed-time";

type Props = {
  seconds?: number | null;
  change: (seconds: number | null) => void;
  label?: string;
  required?: boolean;
};

/** Keep incomplete text local. Valid edits immediately update both views of a BT reading. */
export function ClockInput({ seconds, change, label, required = false }: Props) {
  const [draft, setDraft] = useState<{ text: string; previous: Props["seconds"] }>();
  const incomplete = draft && draft.previous === seconds;
  return <input className="in" inputMode="numeric" autoComplete="off" placeholder="m:ss"
    aria-label={label} data-clock="" aria-invalid={incomplete || undefined}
    style={incomplete ? { borderColor: "var(--error)" } : undefined}
    value={incomplete ? draft.text : seconds == null ? "" : formatClock(seconds)}
    onChange={event => {
      const text = typedTime(event, 6);
      const time = parseSheetTime(text);
      if (time?.kind !== "CLOCK" && (text || required)) {
        setDraft({ text, previous: seconds });
        return;
      }
      setDraft(undefined);
      change(time?.seconds ?? null);
    }} />;
}
