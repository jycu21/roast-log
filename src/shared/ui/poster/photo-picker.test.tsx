import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PhotoPicker } from "./photo-picker";
import { PhotoStrip } from "./photo-strip";

// `capture` makes a phone open the camera with no way to pick from the library.
describe("adding photos", () => {
  it("lets a phone take a photo or pick one from the library", () => {
    const { container } = render(
      <>
        <PhotoPicker files={[]} onChange={() => {}} />
        <PhotoStrip photos={[]} onAdd={() => {}} adding={false} />
      </>,
    );
    const inputs = [...container.querySelectorAll<HTMLInputElement>('input[type="file"]')];
    expect(inputs).toHaveLength(2);
    for (const input of inputs) {
      expect(input).not.toHaveAttribute("capture");
      expect(input).toHaveAttribute("accept", "image/*");
      expect(input.multiple).toBe(true);
    }
  });
});
