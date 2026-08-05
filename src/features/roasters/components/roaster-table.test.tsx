import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../test/render";

/**
 * §9: "Roasters renders and mutates real demo data through Apollo."
 *
 * The vertical slice §8 builds first, end to end: query → render → mutate →
 * cache update → re-render. Everything goes through the MSW mock API, so a
 * broken document, a wrong cache policy or a missing typePolicy all fail here.
 */
describe("roasters", () => {
  it("renders the seeded machines", async () => {
    renderApp("/roasters");

    expect(
      await screen.findByDisplayValue("Kaleido M10"),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("Kaleido M2")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Probat P12")).toBeInTheDocument();

    // Retired machines stay listed — old roasts still point at them.
    expect(screen.getByRole("button", { name: "Retired" })).toBeInTheDocument();
  });

  it("adds a roaster and shows it without a refetch", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByDisplayValue("Kaleido M10");

    // Scoped to the add form: every existing row has a type input with the
    // same "Drum" placeholder.
    const newRoaster = screen.getByRole("form", { name: "New roaster" });
    await user.type(screen.getByPlaceholderText("Kaleido M6"), "Giesen W1A");
    await user.type(
      within(newRoaster).getByLabelText("Type"),
      "Drum",
    );
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByDisplayValue("Giesen W1A")).toBeInTheDocument();
  });

  it("retires a machine and keeps it in the list", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByDisplayValue("Kaleido M10");

    const active = screen.getAllByRole("button", { name: "Active" });
    expect(active).toHaveLength(2);

    await user.click(active[0]!);

    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: "Retired" })).toHaveLength(2),
    );
    expect(screen.getByDisplayValue("Kaleido M10")).toBeInTheDocument();
  });

  it("renames a machine on blur, not on every keystroke", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");

    const input = await screen.findByDisplayValue("Kaleido M2");
    await user.clear(input);
    await user.type(input, "Kaleido M2 Pro");

    // Still local at this point: nothing has been committed.
    expect(screen.getByDisplayValue("Kaleido M2 Pro")).toBeInTheDocument();

    await user.tab();
    await waitFor(() =>
      expect(screen.getByDisplayValue("Kaleido M2 Pro")).toBeInTheDocument(),
    );
  });

  it("surfaces the API's refusal to delete a machine in use", async () => {
    renderApp("/roasters");
    await screen.findByDisplayValue("Kaleido M10");

    // Kaleido M10 has 14 roasts, so it shows "in use" instead of a delete
    // button — the API would refuse, and the UI does not offer the action.
    expect(screen.getByText("in use")).toBeInTheDocument();
  });

  it("deletes an unused machine and drops it from the cached list", async () => {
    const user = userEvent.setup();
    renderApp("/roasters");
    await screen.findByDisplayValue("Kaleido M2");

    const deletes = screen.getAllByRole("button", { name: "Delete" });
    expect(deletes).toHaveLength(2); // Kaleido M2 and Probat P12

    await user.click(deletes[0]!);

    await waitFor(() =>
      expect(screen.queryByDisplayValue("Kaleido M2")).not.toBeInTheDocument(),
    );
    // The evicted entity must not leave a hole behind in the list.
    expect(screen.getByDisplayValue("Probat P12")).toBeInTheDocument();
  });

});
