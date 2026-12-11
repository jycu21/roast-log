import { useRef, useState } from "react";
import { useModalShell } from "../use-modal-shell";

export interface StripPhoto {
  id: string;
  url: string;
}

/** Full screen, so the numbers on the roaster screen can be read. */
function Zoom({ photo, onClose }: { photo: StripPhoto; onClose: () => void }) {
  useModalShell(onClose);
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo" onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(14,19,17,.94)", display: "flex", alignItems: "center", justifyContent: "center", overflow: "auto", cursor: "zoom-out" }}>
      <img src={photo.url} alt="Photo of the Kaleido screen at drop" style={{ maxWidth: "100%", maxHeight: "100dvh", objectFit: "contain" }} />
      <button type="button" aria-label="Close" onClick={onClose}
        style={{ position: "fixed", top: 12, right: 12, width: 44, height: 44, border: 0, borderRadius: 3, background: "rgba(236,236,231,.9)", fontSize: 22, cursor: "pointer" }}>
        ×
      </button>
    </div>
  );
}

/** The roast's photos: one large, thumbnails under it, "+" to add more. Tap the large one to zoom. */
export function PhotoStrip({ photos, onAdd, adding }: { photos: readonly StripPhoto[]; onAdd: (files: File[]) => void; adding: boolean }) {
  const [index, setIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const shown = photos[Math.min(index, photos.length - 1)];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {shown === undefined ? (
        <button type="button" onClick={() => input.current?.click()}
          style={{ width: "100%", aspectRatio: "4 / 3", border: "1.5px dashed #9A978D", background: "var(--line-soft)", color: "var(--muted)", fontSize: 14, cursor: "pointer" }}>
          Photo of the Kaleido screen at drop
        </button>
      ) : (
        <button type="button" aria-label="Zoom photo" onClick={() => setZoomed(true)} style={{ padding: 0, border: 0, background: "#0E1311", cursor: "zoom-in", display: "block", width: "100%" }}>
          <img src={shown.url} alt="Photo of the Kaleido screen at drop" style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block" }} />
        </button>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        {photos.map((photo, i) => (
          <button key={photo.id} type="button" aria-label={`Photo ${i + 1}`} aria-pressed={i === index} onClick={() => setIndex(i)}
            style={{ width: 56, height: 42, padding: 0, border: 0, background: "#0E1311", cursor: "pointer", opacity: i === index ? 1 : 0.7, ...(i === index ? { outline: "2px solid var(--ink)", outlineOffset: 2 } : {}) }}>
            <img src={photo.url} alt="" style={{ width: 56, height: 42, objectFit: "cover", display: "block" }} />
          </button>
        ))}
        <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden aria-label="Add photo"
          onChange={(event) => {
            const picked = [...(event.target.files ?? [])];
            event.target.value = "";
            if (picked.length > 0) onAdd(picked);
          }} />
        <button type="button" aria-label="Add photo" disabled={adding} onClick={() => input.current?.click()}
          style={{ width: 56, height: 42, border: "1px dashed #8A877E", background: "transparent", fontSize: 20, cursor: "pointer", color: "var(--ink-text)" }}>
          +
        </button>
        {photos.length === 0 ? null : <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--muted)" }}>Photo {Math.min(index, photos.length - 1) + 1} of {photos.length}</span>}
      </div>
      {zoomed && shown !== undefined ? <Zoom photo={shown} onClose={() => setZoomed(false)} /> : null}
    </div>
  );
}
