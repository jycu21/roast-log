import type { ChangeEvent } from "react";
import { typeTime } from "./run-sheet";

/**
 * The text of a time field after a keystroke, with its colon put in, and the
 * cursor put back after the same digits once React has written the new value.
 */
export const typedTime = (event: ChangeEvent<HTMLInputElement>): string => {
  const input = event.target;
  const { text, caret } = typeTime(input.value, input.selectionStart ?? input.value.length);
  requestAnimationFrame(() => {
    if (document.activeElement === input) input.setSelectionRange(caret, caret);
  });
  return text;
};
