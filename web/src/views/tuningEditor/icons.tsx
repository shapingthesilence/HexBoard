// The pictures on the layout editor's buttons.


type LayoutToolbarIconKind = "undo" | "redo" | "rotate-counterclockwise" | "rotate-clockwise" | "mirror-horizontal" | "mirror-vertical";
type PaintToolbarIconKind = "brush" | "eyedropper";

// Dependency-free Lucide Brush and Pipette icons (ISC): https://lucide.dev/icons/
function PaintToolbarIcon({ kind }: { kind: PaintToolbarIconKind }) {
  return (
    <svg aria-hidden="true" className="paintToolbarIcon" viewBox="0 0 24 24">
      {kind === "brush" ? (
        <>
          <path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08" />
          <path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02Z" />
        </>
      ) : (
        <>
          <path d="m2 22 1-1h3l9-9" />
          <path d="M3 21v-3l9-9" />
          <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
        </>
      )}
    </svg>
  );
}

export function LayoutToolbarIcon({ kind }: { kind: LayoutToolbarIconKind }) {
  if (kind === "mirror-horizontal") {
    return (
      <svg aria-hidden="true" className="layoutToolbarIcon" viewBox="0 0 24 24">
        <path d="M12 3v18" strokeDasharray="2 2" />
        <path d="M9 7 4 12l5 5M15 7l5 5-5 5" />
      </svg>
    );
  }
  if (kind === "mirror-vertical") {
    return (
      <svg aria-hidden="true" className="layoutToolbarIcon" viewBox="0 0 24 24">
        <path d="M3 12h18" strokeDasharray="2 2" />
        <path d="m7 9 5-5 5 5M7 15l5 5 5-5" />
      </svg>
    );
  }
  const isHistory = kind === "undo" || kind === "redo";
  return (
    <svg aria-hidden="true" className="layoutToolbarIcon" viewBox="0 0 24 24">
      {isHistory ? (
        <path d={kind === "undo" ? "M8 8h7a5 5 0 1 1 0 10h-2M8 8l3-3M8 8l3 3" : "M16 8H9a5 5 0 1 0 0 10h2M16 8l-3-3M16 8l-3 3"} />
      ) : kind === "rotate-clockwise" ? (
        <path d="M17 7a8 8 0 1 0 2 8M13.2 5.7 17 7l-.7-3.9" />
      ) : (
        <path d="M7 7a8 8 0 1 1-2 8M10.8 6.2 7 7l.7-4.2" />
      )}
    </svg>
  );
}
