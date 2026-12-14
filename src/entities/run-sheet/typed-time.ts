import type { ChangeEvent } from "react";
import { typeTime } from "./run-sheet";

/**
 * The text of a time field after a keystroke, with its colon put in, and the
 * cursor put back after the same digits once React has written the new value.
 */
export const typedTime = (event: ChangeEvent<HTMLInputElement>, maxDigits = 4): string => {
  const input = event.target;
  const { text, caret } = typeTime(input.value, input.selectionStart ?? input.value.length, maxDigits);
  requestAnimationFrame(() => {
    if (document.activeElement === input) input.setSelectionRange(caret, caret);
  });
  return text;
};

/** An incomplete clock must never silently save the old time, even in a closed section. */
export function checkClocks(root: HTMLElement | null) {
  const field = root?.querySelector<HTMLInputElement>('input[data-clock][aria-invalid="true"]');
  if (!field) return true;
  for (let parent = field.parentElement; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  field.focus();
  return false;
}
