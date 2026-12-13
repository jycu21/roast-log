import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ExpandablePhoto } from "./expandable-photo";

describe("ExpandablePhoto", () => {
  it("shows the whole photo full screen, and closes again", async () => {
    const user = userEvent.setup();
    render(<ExpandablePhoto url="/photo.jpg" alt="Kaleido M10 screen at drop" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand photo" }));
    const dialog = screen.getByRole("dialog", { name: "Photo" });
    expect(dialog.querySelector("img")).toHaveStyle({ objectFit: "contain" });

    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
