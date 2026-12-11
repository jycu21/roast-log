import { useMediaQuery } from "./use-media-query";

/** Keeps JS-held replacement timings in step with the CSS media query. */
export function usePrefersReducedMotion(): boolean {
  return useMediaQuery("(prefers-reduced-motion: reduce)");
}
