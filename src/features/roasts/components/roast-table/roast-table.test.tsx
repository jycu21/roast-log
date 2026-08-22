import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "../../../../test/render";

/**
 * §9: "Roast log filters and the three-state sort cycle round-trip through the
 * URL" and "Malformed URL filters degrade instead of throwing".
 *
 * The unit tests cover the serialisation contract. These cover the thing that
 * actually breaks in practice: whether the URL, the query variables and the
 * rendered rows all still agree once a real router and a real cache are in the
 * middle.
 */

const rows = () => screen.getAllByRole("link", { name: /Kenya|Colombia|Ethiopia|Guatemala|Brazil/ });

describe("roast log", () => {
  it("renders the seeded log newest first, with no sort in the URL", async () => {
    const { router } = renderApp("/roasts");

    await screen.findByText("14 / 14 roasts shown");
    // The tab default is applied in the query layer, never written to the URL.
    expect(router.state.location.search).toEqual({});
    expect(rows()[0]).toHaveTextContent("Kenya Kiambu AA");
  });

  it("opens a filtered log straight from the URL", async () => {
    renderApp("/roasts?bean=kenya-kiambu-aa");

    await screen.findByText("3 / 14 roasts shown");
    expect(rows()).toHaveLength(3);
  });

  it("AND-s different fields and OR-s values within one", async () => {
    renderApp("/roasts?bean=kenya-kiambu-aa,ethiopia-guji-uraga");
    await screen.findByText("7 / 14 roasts shown");
  });

  it("round-trips a status filter through the URL", async () => {
    // The status count chips used to live above the table and doubled as
    // shortcuts. They moved to Todo to give the log its vertical space back,
    // so the popover is now the only way in — and it writes the same param.
    const user = userEvent.setup();
    const { router } = renderApp("/roasts");
    await screen.findByText("14 / 14 roasts shown");

    await user.click(screen.getByRole("button", { name: /Add filter/i }));
    await user.click(await screen.findByRole("button", { name: "Status" }));
    await user.click(await screen.findByRole("button", { name: /Cupped/ }));
    // The popover stages a draft and commits on Apply, unlike the old chips
    // which wrote straight through.
    await user.click(screen.getByRole("button", { name: "Apply filter" }));

    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({ status: "cupped" }),
    );
    await screen.findByText("11 / 14 roasts shown");

    // Clear again, so this test leaves the log the way it found it.
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    await screen.findByText("14 / 14 roasts shown");
  });

  it("cycles a column through asc, desc and back to no sort at all", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts");
    await screen.findByText("14 / 14 roasts shown");

    // Roasted and Bean are the only sortable headers — the design leaves DTR
    // and Cup as plain text.
    const roasted = screen.getByRole("button", { name: "Sort by Roasted" });

    await user.click(roasted);
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        sort: "roastDate",
        dir: "asc",
      }),
    );

    await user.click(roasted);
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        sort: "roastDate",
        dir: "desc",
      }),
    );

    await user.click(roasted);
    // Third click removes both params. If either had a default value, this
    // click would have nowhere to land and would silently do nothing.
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        sort: undefined,
        dir: undefined,
      }),
    );
  });

  it("actually reorders the rows when sorted, not just the URL", async () => {
    renderApp("/roasts?sort=score&dir=desc");
    await screen.findByText("14 / 14 roasts shown");

    // Batch 08 scored 88.00 — the highest in the seed.
    await waitFor(() =>
      expect(rows()[0]).toHaveTextContent("Colombia El Paraiso"),
    );
  });

  it("removes one token without disturbing the others", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts?process=washed,natural&status=cupped");
    await screen.findByText(/roasts shown/);

    await user.click(screen.getByRole("button", { name: "Remove Process Washed" }));

    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        process: "natural",
        status: "cupped",
      }),
    );
  });

  it("clears every filter at once", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts?bean=kenya-kiambu-aa&q=kenya");
    await screen.findByText(/roasts shown/);

    await user.click(screen.getByRole("button", { name: "Clear all" }));

    await waitFor(() => expect(router.state.location.search).toEqual({}));
    await screen.findByText("14 / 14 roasts shown");
  });

  it("degrades a malformed URL instead of throwing", async () => {
    renderApp("/roasts?sort=vibes&dir=sideways&from=last-tuesday&bean=,,,");

    // Every bad param is dropped by `.catch(undefined)`; the log still opens.
    await screen.findByText("14 / 14 roasts shown");
    expect(screen.queryByText("This page could not load.")).toBeNull();
  });

  it("keeps the filters alive while a roast is selected", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts?bean=kenya-kiambu-aa");
    await screen.findByText("3 / 14 roasts shown");

    await user.click(rows()[0]!);

    // The pane replaced the overlay (the design's two-column layout), so this
    // asserts the pane's own eyebrow rather than a dialog role.
    //
    // waitFor, not a bare findByText: the FIRST selection swaps the index
    // route's fallback pane for the $roastId route, so the node carrying this
    // text is destroyed and rebuilt. findByText can resolve against the
    // outgoing node microseconds before it detaches. Row-to-row selection
    // afterwards is only a param change and does not remount.
    await waitFor(() =>
      expect(screen.getByText("Batch 14 · 01 AUG")).toBeInTheDocument(),
    );

    // The schema lives on the parent route, so the child inherits it — the
    // filter is still in the URL and the table beside it is still filtered.
    expect(router.state.location.search).toMatchObject({
      bean: "kenya-kiambu-aa",
    });
    expect(screen.getByText("3 / 14 roasts shown")).toBeInTheDocument();
  });

  it("shows the newest roast in the pane before anything is clicked", async () => {
    renderApp("/roasts");
    // The design's `sel` falls back to rows[0]; the pane is never blank while
    // the log has rows.
    expect(await screen.findByText("Batch 14 · 01 AUG")).toBeInTheDocument();
  });

  it("404s on a roast id that is not in the log", async () => {
    renderApp("/roasts/roast-nope");
    expect(await screen.findByText("No such roast.")).toBeInTheDocument();
  });

  it("reads a date range as one token, and says which end is set", async () => {
    const user = userEvent.setup();
    const { router } = renderApp("/roasts?from=2026-07-24&to=2026-08-01");
    await screen.findByText(/roasts shown/);

    expect(screen.getByText("is between")).toBeInTheDocument();
    // One chip covering both ends, not one per param.
    expect(
      screen.getByRole("button", { name: /^Remove Roasted/ }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Remove Roasted/ }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        from: undefined,
        to: undefined,
      }),
    );
  });

  it("says 'is after' when only the start of the range is set", async () => {
    renderApp("/roasts?from=2026-07-24");
    await screen.findByText(/roasts shown/);
    expect(screen.getByText("is after")).toBeInTheDocument();
  });

  it("shows the empty state, not a blank table, when nothing matches", async () => {
    renderApp("/roasts?q=zzzznothing");
    // The design quotes the query back when there is one.
    expect(
      await screen.findByText("No roasts match \u201Czzzznothing\u201D"),
    ).toBeInTheDocument();
    expect(screen.getByText("0 / 14 roasts shown")).toBeInTheDocument();
  });
});
