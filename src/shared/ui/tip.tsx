import { useEffect, useId, useRef, useState } from "react";

/**
 * The circled (i) and its panel.
 *
 * Click-to-open, never a native `title` — §7 of the design's conventions is
 * explicit about this, and the reason is that these carry two or three lines
 * of explanation that a browser tooltip truncates and a touch device never
 * shows at all.
 *
 * ONE AT A TIME. The design opens at most one panel across the whole screen,
 * so this closes on any outside pointer-down and on Escape rather than leaving
 * a trail of open panels behind a user who clicked three in a row.
 *
 * The (i) is the only icon in the entire system — everything else is type and
 * rules — so it is drawn as a bordered box with a mono "i" rather than pulled
 * from an icon set.
 */
export function Tip({ text, label }: { text: string; label: string }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span ref={wrapper} className="relative inline-flex items-center">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((was) => !was)}
        className="flex h-4 w-4 cursor-pointer items-center justify-center border border-faint bg-transparent font-mono text-10 leading-none font-semibold tracking-normal text-muted normal-case"
      >
        i
      </button>
      {open ? (
        <span
          id={panelId}
          role="note"
          className="absolute top-[22px] -left-2 z-60 w-[300px] border border-ink bg-white px-4 py-3 text-12 leading-relaxed font-normal tracking-normal text-ink normal-case shadow-panel"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}
