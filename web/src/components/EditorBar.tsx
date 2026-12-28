import { useEffect, useState, type ReactNode, type Ref } from "react";
import { LibraryIcon, OverflowMenu } from "./Library.tsx";

interface SaveAction {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}

interface EditorBarProps {
  /** What is being edited, for labels: "Tuning" or "Sound". */
  itemLabel: string;
  library: { open?: boolean; disabled?: boolean; onOpen: () => void; buttonRef?: Ref<HTMLButtonElement> };
  /** Buttons that open a neighbouring item without the library. */
  browse?: ReactNode;
  /** Name, folder and favorite fields. */
  identity: ReactNode;
  /** Where the current edit is saved. */
  status?: ReactNode;
  /** Editor-specific controls placed before the save buttons: preview, undo. */
  tools?: ReactNode;
  saveBrowser: SaveAction;
  saveHexBoard: SaveAction;
  /** Less common actions for the ••• menu. */
  menu?: ReactNode;
}

/** The header every editor shares: Library, identity, save state, and save actions in one row. */
export function EditorBar({ itemLabel, library, browse, identity, status, tools, saveBrowser, saveHexBoard, menu }: EditorBarProps) {
  return (
    <div className="editorBar">
      <button ref={library.buttonRef} className="editorBarLibrary" type="button" aria-haspopup="dialog" aria-expanded={library.open} disabled={library.disabled} onClick={library.onOpen}>
        <LibraryIcon />
        Library
      </button>
      {browse}
      <div className="editorBarIdentity">{identity}</div>
      {status ? <div className="editorBarStatus">{status}</div> : null}
      <div className="editorBarActions">
        {tools}
        <button type="button" disabled={saveBrowser.disabled} title={saveBrowser.title} onClick={saveBrowser.onClick}>Save to Browser</button>
        <button className="primary" type="button" disabled={saveHexBoard.disabled} title={saveHexBoard.title} onClick={saveHexBoard.onClick}>Save to HexBoard</button>
        {menu ? <OverflowMenu label={`${itemLabel} actions`}>{menu}</OverflowMenu> : null}
      </div>
    </div>
  );
}

/** A labelled field sized for the editor bar. The label sits inside the field's frame; `mark` follows it (an unsaved-changes asterisk). */
export function EditorBarField({ label, grow = false, mark, children }: { label: string; grow?: boolean; mark?: ReactNode; children: ReactNode }) {
  return (
    <label className={`editorBarField${grow ? " grow" : ""}`}>
      <span>{label}{mark}</span>
      {children}
    </label>
  );
}

/** Shown beside a name while the item differs from what was last saved or loaded. */
export function UnsavedMark() {
  return <b className="unsavedMark" title="Changed since it was last saved or loaded" aria-label="Unsaved changes"> *</b>;
}

/** Asks before a save replaces something already stored. "Save as new" keeps both. */
export function OverwriteDialog({ itemLabel, stored, where, name, onOverwrite, onSaveNew, onCancel }: {
  itemLabel: string; stored: string; where: string; name: string; onOverwrite: () => void; onSaveNew?: () => void; onCancel: () => void;
}) {
  return (
    <div className="modalOverlay" role="presentation" onMouseDown={onCancel}>
      <div aria-labelledby="overwriteDialogTitle" aria-modal="true" className="modalPanel stack overwriteDialog" role="alertdialog" onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
        <div>
          <span className="eyebrow">{where}</span>
          <h3 id="overwriteDialogTitle">Overwrite “{stored}”?</h3>
          <p className="muted">
            Saving replaces the {itemLabel} stored as “{stored}”{name !== stored ? ` with “${name}”` : ""}. The stored version cannot be brought back afterwards.
          </p>
        </div>
        <div className="row overwriteDialogActions">
          <button type="button" onClick={onCancel}>Cancel</button>
          {onSaveNew ? <button type="button" onClick={onSaveNew}>Save as new</button> : null}
          <button autoFocus className="primary" type="button" onClick={onOverwrite}>Overwrite</button>
        </div>
      </div>
    </div>
  );
}

/** Asks before opening another sound drops changes that are not saved. */
export function LeaveSoundDialog({ name, onLeave, onCancel }: { name: string; onLeave: () => void; onCancel: () => void }) {
  // Back to the button that asked, so it can be pressed again.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); }, [opener]);
  return (
    <div className="modalOverlay" role="presentation" onMouseDown={onCancel}>
      <div aria-labelledby="leaveSoundTitle" aria-modal="true" className="modalPanel stack overwriteDialog" role="alertdialog" onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
        <div>
          <h3 id="leaveSoundTitle">“{name}” is not saved</h3>
          <p className="muted">Opening another sound drops your changes, and Undo cannot bring them back.</p>
        </div>
        <div className="row overwriteDialogActions">
          <button autoFocus type="button" onClick={onCancel}>Keep editing</button>
          <button className="primary" type="button" onClick={onLeave}>Drop changes</button>
        </div>
      </div>
    </div>
  );
}

/** Asks before opening a sound the HexBoard cannot play. */
export function OverBudgetDialog({ name, percent, onOpen, onCancel }: { name: string; percent: number; onOpen: () => void; onCancel: () => void }) {
  return (
    <div className="modalOverlay" role="presentation" onMouseDown={onCancel}>
      <div aria-labelledby="overBudgetTitle" aria-modal="true" className="modalPanel stack overwriteDialog" role="alertdialog" onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); } }}>
        <div>
          <h3 id="overBudgetTitle">Your HexBoard cannot play “{name}”</h3>
          <p className="muted">
            It needs {percent}% of the DSP budget. Open it anyway to turn down effects, Drive or modulation. The synth stays silent until the sound fits, then plays it.
          </p>
        </div>
        <div className="row overwriteDialogActions">
          <button autoFocus type="button" onClick={onCancel}>Cancel</button>
          <button className="primary" type="button" onClick={onOpen}>Open anyway</button>
        </div>
      </div>
    </div>
  );
}

/** Star toggle for the item being edited. */
export function EditorBarFavorite({ on, disabled, onToggle }: { on: boolean; disabled?: boolean; onToggle: () => void }) {
  return (
    <button className="editorBarFavorite" type="button" aria-pressed={on} aria-label={on ? "Remove from favorites" : "Add to favorites"} title={on ? "Remove from favorites" : "Add to favorites"} disabled={disabled} onClick={onToggle}>
      {on ? "★" : "☆"}
    </button>
  );
}

/** Two-part save state: this browser, then the HexBoard. */
export function SaveState({ browser, device, error }: { browser: "saved" | "draft"; device: "saved" | "unsaved" | "offline"; error?: string }) {
  if (error) return <span className="saveState error">{error}</span>;
  return (
    <span className="saveState">
      <span data-state={browser === "saved" ? "ok" : "pending"}>{browser === "saved" ? "Saved in browser" : "Draft kept in browser"}</span>
      <span data-state={device === "saved" ? "ok" : device === "unsaved" ? "pending" : "off"}>{device === "saved" ? "Saved on HexBoard" : device === "unsaved" ? "Changes not saved to HexBoard" : "Offline"}</span>
    </span>
  );
}

/** Inline form shown under the bar after choosing "New folder…" in the folder field. */
export function NewFolderForm({ maxLength, onCreate, onCancel }: { maxLength?: number; onCreate: (name: string) => boolean; onCancel: () => void }) {
  return (
    <form
      className="editorBarExtra"
      onSubmit={(event) => {
        event.preventDefault();
        const input = event.currentTarget.elements.namedItem("folder");
        if (input instanceof HTMLInputElement && onCreate(input.value)) onCancel();
      }}
    >
      <label className="field">
        <span>New folder name</span>
        <input autoFocus name="folder" maxLength={maxLength} placeholder="e.g. Pads/Warm" onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onCancel(); } }} />
      </label>
      <button type="submit">Create folder</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </form>
  );
}
