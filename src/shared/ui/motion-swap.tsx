import {
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion";

export type MotionDirection = "forward" | "back";
export type MotionVariant = "panel" | "step";

const TIMING: Record<MotionVariant, { out: number; in: number }> = {
  panel: { out: 90, in: 160 },
  step: { out: 90, in: 180 },
};

/**
 * Replaces content in place: the old content leaves first, then the new
 * content enters inside the same layout box. This is intentionally for local
 * state changes (selected roast, planner step), not routed pages.
 */
export function MotionSwap({
  motionKey,
  direction = "forward",
  variant,
  className = "",
  children,
}: {
  motionKey: string | number;
  direction?: MotionDirection;
  variant: MotionVariant;
  className?: string;
  children: ReactNode;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const shown = useRef({ key: motionKey, children });
  const latest = useRef({ key: motionKey, children, direction });
  const [phase, setPhase] = useState<"idle" | "out" | "in">("idle");

  latest.current = { key: motionKey, children, direction };

  if (shown.current.key === motionKey && phase === "idle")
    shown.current.children = children;

  if (reducedMotion && shown.current.key !== motionKey) {
    shown.current = { key: motionKey, children };
  }

  useLayoutEffect(() => {
    if (shown.current.key === motionKey || reducedMotion) return;

    const timing = TIMING[variant];
    setPhase("out");
    const replace = window.setTimeout(() => {
      shown.current = {
        key: latest.current.key,
        children: latest.current.children,
      };
      setPhase("in");
    }, timing.out);
    const settle = window.setTimeout(() => setPhase("idle"), timing.out + timing.in);

    return () => {
      window.clearTimeout(replace);
      window.clearTimeout(settle);
    };
  }, [motionKey, reducedMotion, variant]);

  const motionDirection = latest.current.direction;
  return (
    <div
      data-motion={variant}
      data-motion-phase={phase}
      className={`${className} motion-swap motion-swap-${variant}-${phase}-${motionDirection}`.trim()}
    >
      {shown.current.children}
    </div>
  );
}
