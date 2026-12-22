import { describe, expect, it } from "vitest";
import { fitView, MIN_SPAN, panBy, pinch, shownOf, viewText, zoomAround } from "./bt-zoom";

const domain = { low: 90, high: 210 };

describe("BT zoom", () => {
  it("shows the whole domain when there is no view, or the view is as wide as it", () => {
    expect(shownOf(null, domain)).toEqual({ lo: 90, hi: 210 });
    expect(fitView(80, 200, domain)).toBeNull();
  });

  it("keeps a view inside the domain and no narrower than the least span", () => {
    expect(fitView(200, 30, domain)).toEqual({ lo: 180, hi: 210 });
    expect(fitView(60, 30, domain)).toEqual({ lo: 90, hi: 120 });
    expect(fitView(150, 2, domain)).toEqual({ lo: 150, hi: 150 + MIN_SPAN });
  });

  it("zooms with the given BT in the middle, then back out to the whole chart", () => {
    const view = zoomAround(null, domain, 0.5, 170);
    expect(view).toEqual({ lo: 140, hi: 200 });
    expect(zoomAround(view, domain, 4, 170)).toBeNull();
  });

  it("zooms in on a step near an end without leaving the chart", () => {
    expect(zoomAround(null, domain, 0.25, 205)).toEqual({ lo: 180, hi: 210 });
  });

  it("moves along BT and stops at the ends", () => {
    const view = { lo: 140, hi: 170 };
    expect(panBy(view, domain, 10)).toEqual({ lo: 150, hi: 180 });
    expect(panBy(view, domain, 100)).toEqual({ lo: 180, hi: 210 });
    expect(panBy(null, domain, 10)).toBeNull();
  });

  it("keeps the BT between the fingers between them as they spread", () => {
    // Fingers 100 px apart around 150 °C in the middle of the whole chart, then 200 px apart.
    expect(pinch({ lo: 90, hi: 210 }, domain, 150, 100, 200, 0.5)).toEqual({ lo: 120, hi: 180 });
    // Pinching closed past the whole chart shows it all.
    expect(pinch({ lo: 120, hi: 180 }, domain, 150, 200, 50, 0.5)).toBeNull();
  });

  it("names the view in whole degrees", () => {
    expect(viewText({ lo: 149.6, hi: 185.2 })).toBe("150–185 °C");
  });
});
