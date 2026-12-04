/** Curved-arrow glyph for undo/redo buttons; redo mirrors undo. */
export function HistoryIcon({direction}: {direction: "undo" | "redo"}) {
  return (
    <svg className="history-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"
      style={{display: "inline-block", verticalAlign: "-3px", marginRight: 4, flex: "none", transform: direction === "redo" ? "scaleX(-1)" : undefined}}
      fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 6.5h6.25a3.25 3.25 0 0 1 0 6.5H7"/>
      <path d="M6.25 3.75 3.5 6.5l2.75 2.75"/>
    </svg>
  );
}
