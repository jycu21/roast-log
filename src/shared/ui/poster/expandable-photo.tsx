import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useModalShell } from "../use-modal-shell";

/** The whole photo, full screen, so the numbers on the roaster screen can be read. */
export function PhotoViewer({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  useModalShell(onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo" onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(14,19,17,.94)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "auto", cursor: "zoom-out" }}>
      <img src={url} alt={alt} style={{ maxWidth: "100%", maxHeight: "100dvh", objectFit: "contain" }} />
      <button type="button" aria-label="Close" onClick={onClose}
        style={{ position: "fixed", top: 12, right: 12, width: 44, height: 44, border: 0, borderRadius: 3, background: "rgba(236,236,231,.9)", fontSize: 22, cursor: "pointer" }}>
        ×
      </button>
    </div>
  );
}

const expandButton: CSSProperties = {
  position: "absolute", right: 10, bottom: 10, width: 40, height: 40, border: 0, borderRadius: 999,
  background: "rgba(14,19,17,.8)", color: "var(--paper)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", padding: 0,
};

/**
 * A 4:3 crop of the photo, with a button that shows the whole picture. Until
 * the picture arrives the box stays plain grey: the browser would otherwise
 * draw the alt text where the photo goes. Screen readers still get the alt.
 */
export function ExpandablePhoto({ url, alt }: { url: string; alt: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setLoaded(image.current?.complete === true && image.current.naturalWidth > 0);
  }, [url]);
  return (
    <div style={{ position: "relative", background: "var(--line-soft)" }}>
      <img ref={image} src={url} alt={alt} onLoad={() => setLoaded(true)}
        style={{ display: "block", width: "100%", aspectRatio: "4 / 3", objectFit: "cover", color: "transparent", opacity: loaded ? 1 : 0 }} />
      <button type="button" aria-label="Expand photo" title="See the whole photo" onClick={() => setOpen(true)} style={expandButton}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
        </svg>
      </button>
      {open ? <PhotoViewer url={url} alt={alt} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}
