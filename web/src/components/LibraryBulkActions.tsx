import { useState } from "react";

/** What "Delete selected" removes, and where from, for its confirmation. */
export interface LibraryBulkDeletion {
  /** One item and several, as a player calls them: "sound", "sounds". */
  noun: string;
  plural: string;
  /** The library, shown above the question: "HexBoard Library". */
  library: string;
  /** Where the items are deleted from: "your HexBoard", "this browser". */
  from: string;
  names: string[];
  /** Why these cannot be deleted, when they cannot: the dialog says so instead. */
  blocked?: string;
  onDelete: () => void;
}

interface LibraryBulkActionsProps {
  selectedCount: number;
  visibleCount: number;
  allVisibleSelected: boolean;
  transferLabel: string;
  busy?: boolean;
  transferDisabled?: boolean;
  showSelectVisible?: boolean;
  onSelectVisible: (selected: boolean) => void;
  onClear: () => void;
  onTransfer: () => void;
  onExport: () => void;
  deletion?: LibraryBulkDeletion;
}

const shownNames = 8;

/** The names a deletion lists, and how many more it does not show. */
export function deletionPreview(names: string[], limit = shownNames): { shown: string[]; more: number } {
  // Seven names and "…and 1 more" says less than the eighth name would.
  if (names.length <= limit) return { shown: names, more: 0 };
  return { shown: names.slice(0, limit - 1), more: names.length - (limit - 1) };
}

export function deletionCount(count: number, noun: string, plural: string): string {
  return count === 1 ? `1 ${noun}` : `${count} ${plural}`;
}

export function LibraryBulkActions({
  selectedCount,
  visibleCount,
  allVisibleSelected,
  transferLabel,
  busy = false,
  transferDisabled = false,
  showSelectVisible = true,
  onSelectVisible,
  onClear,
  onTransfer,
  onExport,
  deletion
}: LibraryBulkActionsProps) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="libraryBulk">
      {showSelectVisible ? (
        <label className="checkField">
          <input
            checked={visibleCount > 0 && allVisibleSelected}
            disabled={busy || visibleCount === 0}
            type="checkbox"
            onChange={(event) => onSelectVisible(event.target.checked)}
          />
          <span>Select shown</span>
        </label>
      ) : null}
      <span className="muted">{selectedCount > 0 ? `${selectedCount} selected` : `${visibleCount} shown`}</span>
      {selectedCount > 0 ? (
      <div className="row">
        <button disabled={busy || transferDisabled || selectedCount === 0} type="button" onClick={onTransfer}>{transferLabel}</button>
        <button disabled={busy || selectedCount === 0} type="button" onClick={onExport}>Export selected</button>
        {deletion ? <button className="warning" disabled={busy || selectedCount === 0} type="button" onClick={() => setConfirming(true)}>Delete selected</button> : null}
        <button disabled={busy || selectedCount === 0} type="button" onClick={onClear}>Clear</button>
      </div>
      ) : null}
      {confirming && deletion && deletion.names.length > 0 ? (
        <DeleteSelectedDialog deletion={deletion} onCancel={() => setConfirming(false)} onDelete={() => { setConfirming(false); deletion.onDelete(); }} />
      ) : null}
    </div>
  );
}

/** Asks before deleting the selected items, naming them. Cancel has focus, so Enter keeps them. */
export function DeleteSelectedDialog({ deletion, onCancel, onDelete }: { deletion: LibraryBulkDeletion; onCancel: () => void; onDelete: () => void }) {
  const { names, noun, plural } = deletion;
  const { shown, more } = deletionPreview(names);
  const what = deletionCount(names.length, noun, plural);
  return (
    <div className="modalOverlay" role="presentation" onMouseDown={onCancel}>
      <div aria-labelledby="deleteSelectedTitle" aria-describedby="deleteSelectedText" aria-modal="true" className="modalPanel stack overwriteDialog deleteSelectedDialog" role="alertdialog"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
        <div>
          <span className="eyebrow">{deletion.library}</span>
          <h3 id="deleteSelectedTitle">{names.length === 1 ? `Delete “${names[0]}”?` : `Delete ${what}?`}</h3>
          <p className={deletion.blocked ? "error" : "muted"} id="deleteSelectedText">
            {deletion.blocked ?? `${names.length === 1 ? `This ${noun} is` : `These ${plural} are`} deleted from ${deletion.from} for good. This cannot be undone.`}
          </p>
        </div>
        {names.length > 1 ? (
          <ul className="deleteSelectedNames">
            {shown.map((name, index) => <li key={index}>{name}</li>)}
            {more ? <li className="muted">…and {more} more</li> : null}
          </ul>
        ) : null}
        <div className="row overwriteDialogActions">
          <button autoFocus type="button" onClick={onCancel}>Cancel</button>
          <button className="warning" disabled={!!deletion.blocked} type="button" onClick={onDelete}>Delete {what}</button>
        </div>
      </div>
    </div>
  );
}
