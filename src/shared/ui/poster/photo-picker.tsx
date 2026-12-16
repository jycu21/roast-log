import { useEffect, useRef, useState } from "react";
import { CameraIcon } from "./icons";

/** A picked file's preview, freed when the thumbnail goes. */
function useObjectUrl(file: File): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") return;
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);
  return url;
}

function Thumb({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useObjectUrl(file);
  return (
    <span style={{ width: 96, height: 72, background: "#0E1311", position: "relative", flexShrink: 0 }}>
      {url === null ? null : <img src={url} alt="" style={{ width: 96, height: 72, objectFit: "cover", display: "block" }} />}
      <button type="button" aria-label="Remove photo" onClick={onRemove}
        style={{ position: "absolute", top: 2, right: 2, width: 22, height: 22, border: 0, background: "rgba(236,236,231,.9)", fontSize: 14, lineHeight: 1, cursor: "pointer", padding: 0 }}>
        ×
      </button>
    </span>
  );
}

/**
 * Photos of the roaster screen before they upload. With `camera`, Take photo
 * opens the camera straight away and From library opens the photo library.
 */
export function PhotoPicker({ files, onChange, camera = false }: { files: readonly File[]; onChange: (files: File[]) => void; camera?: boolean }) {
  const library = useRef<HTMLInputElement>(null);
  const shoot = useRef<HTMLInputElement>(null);
  const add = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])];
    event.target.value = "";
    if (picked.length > 0) onChange([...files, ...picked]);
  };
  const tile = { width: 96, height: 72, border: "1px dashed #161512", background: "transparent", fontFamily: "inherit", fontSize: 13, fontWeight: 500, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, color: "var(--ink-text)" } as const;
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {files.map((file, index) => (
        <Thumb key={`${file.name}-${file.lastModified}-${index}`} file={file} onRemove={() => onChange(files.filter((_, i) => i !== index))} />
      ))}
      <input ref={library} type="file" accept="image/*" multiple hidden aria-label="Add photo" onChange={add} />
      {camera && <input ref={shoot} type="file" accept="image/*" capture="environment" hidden aria-label="Take photo with the camera" onChange={add} />}
      {camera && <button type="button" onClick={() => shoot.current?.click()} style={tile}><CameraIcon />Take photo</button>}
      <button type="button" onClick={() => library.current?.click()} style={tile}>
        {camera ? null : <CameraIcon />}
        {camera ? "From library" : "Add photo"}
      </button>
    </div>
  );
}
