/** The stretch of rising BT a chart shows, in °C. */
export interface BtView {
  lo: number;
  hi: number;
}

/** All the BT a chart can show, in °C. */
export interface BtDomain {
  low: number;
  high: number;
}

/** The narrowest view, in °C: closer than this a step's change is already plain. */
export const MIN_SPAN = 12;

/**
 * A view `span` wide from `lo`, kept inside the domain and no narrower than
 * MIN_SPAN. A view as wide as the domain is null: the whole chart.
 */
export function fitView(lo: number, span: number, domain: BtDomain): BtView | null {
  const full = domain.high - domain.low;
  const width = Math.min(full, Math.max(Math.min(MIN_SPAN, full), span));
  if (width >= full - 0.01) return null;
  const from = Math.min(domain.high - width, Math.max(domain.low, lo));
  return { lo: from, hi: from + width };
}

/** What a view shows: all of the domain when there is none, else the view kept inside it. */
export const shownOf = (view: BtView | null, domain: BtDomain): BtView => {
  const kept = view ? fitView(view.lo, view.hi - view.lo, domain) : null;
  return kept ?? { lo: domain.low, hi: domain.high };
};

/** Zooms by `factor` (under 1 zooms in) with `centre` in the middle of the view. */
export function zoomAround(view: BtView | null, domain: BtDomain, factor: number, centre: number): BtView | null {
  const shown = shownOf(view, domain);
  const span = (shown.hi - shown.lo) * factor;
  return fitView(centre - span / 2, span, domain);
}

/** Moves the view along BT by `by` °C, keeping its width. */
export function panBy(view: BtView | null, domain: BtDomain, by: number): BtView | null {
  const shown = shownOf(view, domain);
  return fitView(shown.lo + by, shown.hi - shown.lo, domain);
}

/**
 * Pinching: the view as it was when the fingers went down, the BT under the
 * point between them then, how far apart they were then and now, and where
 * the point between them is now, as a fraction of the plot's width. The BT
 * that was between the fingers stays between them.
 */
export function pinch(start: BtView, domain: BtDomain, at: number, apart0: number, apart1: number, fraction: number): BtView | null {
  const span = Math.min(domain.high - domain.low, Math.max(MIN_SPAN, (start.hi - start.lo) * (apart0 / apart1)));
  return fitView(at - fraction * span, span, domain);
}

/** The view's ends as whole degrees, e.g. "150–185 °C". */
export const viewText = (view: BtView) => `${Math.round(view.lo)}–${Math.round(view.hi)} °C`;
