import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RoastCurve } from "./roast-curve";
import { parseRoasTime } from "./roastime";

const csv = [
  "Untitled Roast,,,,,,,,,",
  "Timeline,Index,Time,IBTS Temp,Bean Probe Temp,IBTS ROR,Bean Probe ROR,Power Setting,Drum Setting,Fan Setting",
  ",0,0:00,25,190,84,-2,9,8,2",
  ",1,0:01,26.33,188.92,80,-10,7,8,3",
  ",2,0:02,0,0,0.00,0,7,8,3",
].join("\r\n");
const roast = { number: "R-001", curveCsvId: "sample", dryEndSeconds: null, firstCrackSeconds: 1, dropSeconds: 2 };

afterEach(() => vi.unstubAllGlobals());

it("keeps the two probe readings and settings aligned and skips RoasTime's zero padding", () => {
  expect(parseRoasTime(csv)).toEqual([
    { seconds: 0, ibts: 25, probe: 190, ibtsRor: 84, probeRor: -2, power: 9, drum: 8, fan: 2 },
    { seconds: 1, ibts: 26.33, probe: 188.92, ibtsRor: 80, probeRor: -10, power: 7, drum: 8, fan: 3 },
  ]);
  expect(parseRoasTime(csv.replace("0:01", "0:03"))).toBeNull();
  expect(parseRoasTime(csv.replace("26.33", ""))).toBeNull();
  expect(parseRoasTime(csv.replace("0,0,0.00,0,7", "27,186,75,-8,7"))).toHaveLength(3);
});

it("shows both curves, their rates and the settings at the selected second", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(csv)));
  render(<RoastCurve roast={roast}>Photo</RoastCurve>);
  const slider = await screen.findByRole("slider");
  expect(slider.querySelectorAll("polyline")).toHaveLength(4);
  expect(slider.querySelectorAll('[data-control="power"] rect')).toHaveLength(2);
  expect(slider.querySelectorAll('[data-control="fan"] rect')).toHaveLength(2);
  expect(slider.querySelectorAll('[data-control="drum"] rect')).toHaveLength(1);
  expect(slider.querySelector('[data-control="power"]')).toHaveTextContent("P9");
  expect(slider.querySelector('[data-control="power"]')).toHaveTextContent("P7");
  expect(slider.querySelector('[data-control="fan"]')).toHaveTextContent("F2");
  expect(slider.querySelector('[data-control="fan"]')).toHaveTextContent("F3");
  expect(slider.querySelector('[data-control="drum"]')).toHaveTextContent("D8");
  expect(slider).toHaveAttribute("aria-valuemax", "1");
  expect(slider).toHaveAttribute("aria-valuetext", expect.stringContaining("IBTS 26.33 °C, bean probe 188.92 °C"));
  expect(slider).toHaveAttribute("aria-valuetext", expect.stringContaining("power 7, fan 3, drum 8"));
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(slider).toHaveAttribute("aria-valuetext", expect.stringContaining("rates 84 and -2"));
  expect(slider).toHaveAttribute("aria-valuetext", expect.stringContaining("power 9, fan 2, drum 8"));
  expect(screen.getByRole("link", { name: "Download CSV" })).toHaveAttribute("href", "/api/attachments/sample/content");
  expect(screen.queryByText("Photo")).toBeNull();
});

it("keeps the existing photo view for a missing or invalid CSV", async () => {
  const fetch = vi.fn(async () => new Response("other,data"));
  vi.stubGlobal("fetch", fetch);
  const { rerender } = render(<RoastCurve roast={{ ...roast, curveCsvId: undefined }}>Photo</RoastCurve>);
  expect(screen.getByText("Photo")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
  rerender(<RoastCurve roast={roast}>Photo</RoastCurve>);
  expect(await screen.findByText("Photo")).toBeVisible();
});
