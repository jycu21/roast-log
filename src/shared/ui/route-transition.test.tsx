import { act, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { renderApp } from "../../test/render";

describe("the shared route transition", () => {
  it("covers section changes briefly without retriggering inside a section", async () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const { router } = renderApp("/roasts");

    expect(await screen.findByText("Loading")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByText("Loading")).not.toBeInTheDocument(),
      { timeout: 1_200 },
    );

    await act(async () => {
      await router.navigate({ to: "/roasts/$roastId", params: { roastId: "roast-13" } });
    });
    expect(router.state.location.pathname).toBe("/roasts/roast-13");
    expect(screen.queryByText("Loading")).not.toBeInTheDocument();

    await act(async () => {
      await router.navigate({ to: "/green-lots" });
    });
    expect(router.state.location.pathname).toBe("/green-lots");
    expect(screen.getByText("Loading")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByText("Loading")).not.toBeInTheDocument(),
      { timeout: 1_200 },
    );
    expect(await screen.findByRole("heading", { name: "Green lots" })).toBeInTheDocument();
  });
});
