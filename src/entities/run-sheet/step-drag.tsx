import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { combine } from "@atlaskit/pragmatic-drag-and-drop/combine";
import { draggable, dropTargetForElements, monitorForElements } from "@atlaskit/pragmatic-drag-and-drop/element/adapter";
import { setCustomNativeDragPreview } from "@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview";
import { attachClosestEdge, extractClosestEdge } from "@atlaskit/pragmatic-drag-and-drop-hitbox/closest-edge";

type Edge = "top" | "bottom";

/** Drags carry which sheet they belong to, so a step cannot land in another sheet on the same page. */
const stepOf = (data: Record<string | symbol, unknown>) =>
  typeof data.sheet === "string" && typeof data.index === "number" ? { sheet: data.sheet, index: data.index } : null;

/** Calls `onDrop` when a step of `sheet` is dropped on another of its steps. */
export function useStepDrops(sheet: string, onDrop: (from: number, onto: number, edge: Edge) => void) {
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(
    () =>
      monitorForElements({
        canMonitor: ({ source }) => stepOf(source.data)?.sheet === sheet,
        onDrop: ({ source, location }) => {
          const from = stepOf(source.data);
          const target = location.current.dropTargets[0];
          const onto = target ? stepOf(target.data) : null;
          const edge = target ? extractClosestEdge(target.data) : null;
          if (from === null || onto === null || (edge !== "top" && edge !== "bottom")) return;
          latest.current(from.index, onto.index, edge);
        },
      }),
    [sheet],
  );
}

const gripStyle: CSSProperties = {
  width: 28, height: 44, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
  fontSize: 18, color: "var(--muted)", cursor: "grab", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none",
};

/**
 * One step of a sheet that can be dragged by its grip and dropped on. Only
 * the grip is draggable, so text in the step's inputs still selects as usual;
 * the drag shows a small tag with the step's time and stage.
 */
export function DragStep({
  as: Tag,
  sheet,
  index,
  label,
  style,
  children,
}: {
  as: "tr" | "li";
  sheet: string;
  index: number;
  /** What the drag tag says, such as "5:00 · Maillard". */
  label: string;
  style?: CSSProperties;
  children: (grip: ReactNode) => ReactNode;
}) {
  const row = useRef<HTMLElement | null>(null);
  const grip = useRef<HTMLSpanElement | null>(null);
  const [edge, setEdge] = useState<Edge | null>(null);
  const [dragging, setDragging] = useState(false);
  const latest = useRef({ index, label });
  latest.current = { index, label };

  useEffect(() => {
    const element = row.current;
    const handle = grip.current;
    if (element === null || handle === null) return;
    const show = (data: Record<string | symbol, unknown>, source: Record<string | symbol, unknown>) => {
      const kind = extractClosestEdge(data);
      setEdge(stepOf(source)?.index === latest.current.index || (kind !== "top" && kind !== "bottom") ? null : kind);
    };
    return combine(
      draggable({
        element: handle,
        getInitialData: () => ({ sheet, index: latest.current.index }),
        onGenerateDragPreview: ({ nativeSetDragImage }) =>
          setCustomNativeDragPreview({
            nativeSetDragImage,
            render: ({ container }) => {
              const tag = document.createElement("div");
              tag.textContent = latest.current.label;
              Object.assign(tag.style, {
                padding: "8px 12px", background: "#161512", color: "#ecece7", borderRadius: "3px",
                fontFamily: "Geist, system-ui, sans-serif", fontSize: "14px", fontWeight: "500", whiteSpace: "nowrap",
              });
              container.appendChild(tag);
            },
          }),
        onDragStart: () => setDragging(true),
        onDrop: () => setDragging(false),
      }),
      dropTargetForElements({
        element,
        canDrop: ({ source }) => stepOf(source.data)?.sheet === sheet,
        getData: ({ input }) => attachClosestEdge({ sheet, index: latest.current.index }, { element, input, allowedEdges: ["top", "bottom"] }),
        onDragEnter: ({ self, source }) => show(self.data, source.data),
        onDrag: ({ self, source }) => show(self.data, source.data),
        onDragLeave: () => setEdge(null),
        onDrop: () => setEdge(null),
      }),
    );
  }, [sheet]);

  const gripNode = (
    <span ref={grip} aria-hidden="true" className="grip" style={gripStyle}>⠿</span>
  );
  return (
    <Tag
      ref={(node: HTMLElement | null) => { row.current = node; }}
      className={edge === null ? undefined : `drop-${edge}`}
      style={dragging ? { ...style, opacity: 0.4 } : style}
    >
      {children(gripNode)}
    </Tag>
  );
}
