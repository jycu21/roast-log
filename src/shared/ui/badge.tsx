import type { ReactNode } from "react";

/**
 * The design's hairline token — the small boxed caps that say what a thing IS.
 *
 * Four tones and no more, because each one is a claim rather than a decoration:
 *
 *   neutral  a plain fact, no evidence attached
 *   brown    the accent: needs you, or is the thing being emphasised
 *   sage     established — measured, cupped, promoted, available
 *   blue     configured — declared by the machine or by a person, not derived
 *
 * The border is a lighter cast of the text colour rather than the text colour
 * itself; a 9px box in full-strength brown reads as a button.
 */
export type BadgeTone = "neutral" | "brown" | "sage" | "blue";

const TONE: Record<BadgeTone, string> = {
  neutral: "border-hair text-muted",
  brown: "border-brown-rule text-brown",
  sage: "border-sage-rule text-sage",
  blue: "border-blue-rule text-blue",
};

export function Badge({
  tone = "neutral",
  children,
  className = "",
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-block w-max shrink-0 border px-1.5 py-1 font-mono text-9 font-bold tracking-badge uppercase ${TONE[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
