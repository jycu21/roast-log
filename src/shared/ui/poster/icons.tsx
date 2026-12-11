const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, "aria-hidden": true } as const;

export const LogIcon = () => <svg {...svg}><path d="M4 6h16M4 12h16M4 18h10" /></svg>;
export const BeanIcon = () => (
  <svg {...svg}><ellipse cx="12" cy="12" rx="6" ry="8.5" transform="rotate(25 12 12)" /><path d="M9 5c3 3 3 11 6 14" /></svg>
);
export const CupIcon = () => (
  <svg {...svg}><path d="M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z" /><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17" /><path d="M8 3v3M12 3v3" /></svg>
);
export const RoasterIcon = () => (
  <svg {...svg}><rect x="3" y="7" width="18" height="12" rx="2" /><circle cx="12" cy="13" r="3.5" /><path d="M8 7V4h8v3" /></svg>
);
export const SearchIcon = ({ size = 22, stroke = "#17160F", weight = 1.6 }: { size?: number; stroke?: string; weight?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={weight} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>
);
export const AccountIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#17160F" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>
);
export const PlusIcon = ({ size = 40 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="#17160F" strokeWidth="1.4" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);
export const BackIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#161512" strokeWidth="1.8" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
);
export const CameraIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#161512" strokeWidth="1.6" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
);
