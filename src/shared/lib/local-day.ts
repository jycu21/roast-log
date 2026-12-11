/** yyyy-mm-dd of a moment, on this device's calendar: the roaster's day, not UTC's. */
export const localDay = (at: Date): string =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
