import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { folderChoices, folderNamed, type FolderChoice } from "./folderChoices.ts";

interface FolderFieldProps {
  value: string;
  /** Stored folders, in the order to list them. */
  folders: readonly string[];
  /** The name of a folder path, and of no folder. */
  folderLabel: (path: string) => string;
  /** The path that means no folder, always offered. */
  unfiled?: string;
  maxLength?: number;
  disabled?: boolean;
  onChange: (path: string) => void;
}

/** Choose a folder, search for one or name a new one. A click empties the field
 * and lists every folder, the current one first; it stays until another is
 * chosen or typed, and Escape or leaving the field empty keeps it. */
export function FolderField({ value, folders, folderLabel, unfiled = "", maxLength, disabled, onChange }: FolderFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [typed, setTyped] = useState<string>(); // Undefined while the menu is closed.
  const [active, setActive] = useState(-1);
  const before = useRef(value);
  const open = typed !== undefined && !disabled;
  const current = open ? before.current : value;
  const all = [unfiled, ...folders.filter((path) => path !== unfiled)];
  const choices = open ? folderChoices(all, current, typed, folderLabel) : [];

  const show = (text: string) => {
    if (typed === undefined) before.current = value;
    setTyped(text);
    // Enter takes the best match, which is marked; with nothing typed it takes nothing.
    setActive(text.trim() ? 0 : -1);
  };
  const type = (text: string) => {
    const kept = typed === undefined ? value : before.current;
    show(text);
    onChange(text.trim() ? folderNamed(all, text, folderLabel) ?? text : kept);
  };
  const close = () => { setTyped(undefined); setActive(-1); };
  const choose = (choice: FolderChoice) => { onChange(choice.path); close(); };

  // The top layer keeps the menu clear of the bar's and the dialog's edges.
  useLayoutEffect(() => {
    const list = menu.current, field = input.current;
    if (!open || !list || !field) return;
    const place = () => {
      const box = (field.closest(".editorBarField") ?? field).getBoundingClientRect();
      const below = window.innerHeight - box.bottom - 12, above = box.top - 12, up = below < 180 && above > below;
      const width = Math.min(Math.max(box.width, 220), window.innerWidth - 16);
      list.style.width = `${width}px`;
      list.style.left = `${Math.max(8, Math.min(box.left, window.innerWidth - width - 8))}px`;
      list.style.maxHeight = `${Math.min(320, up ? above : below)}px`;
      list.style.top = up ? "auto" : `${box.bottom + 4}px`;
      list.style.bottom = up ? `${window.innerHeight - box.top + 4}px` : "auto";
    };
    list.showPopover?.();
    place();
    const moved = (event: Event) => { if (event.target !== list) place(); };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", moved, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", moved, true);
    };
  }, [open]);
  useEffect(() => { menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }); }, [active, typed]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) { show(""); return; }
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(active < 0 ? (step > 0 ? 0 : choices.length - 1) : (active + step + choices.length) % choices.length);
    } else if (open && event.key === "Enter") {
      event.preventDefault();
      if (choices[active]) choose(choices[active]); else close();
    } else if (open && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onChange(before.current);
      close();
    }
  };
  const name = (path: string) => (path === unfiled ? "" : path);
  return (
    <>
      <input ref={input} role="combobox" aria-label="Folder" aria-expanded={open} aria-controls={open ? id : undefined} aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined} autoComplete="off" spellCheck={false}
        value={open ? typed : name(value)} placeholder={folderLabel(current)} maxLength={maxLength} disabled={disabled}
        onClick={() => { if (!open) show(""); }} onChange={(event) => type(event.target.value)} onKeyDown={onKeyDown} onBlur={close} />
      {open ? (
        // A press keeps the field focused; a click must not reach the label, which would open the menu again.
        <div ref={menu} id={id} className="folderMenu" role="listbox" aria-label="Folders" popover="manual"
          onMouseDown={(event) => event.preventDefault()} onClick={(event) => event.preventDefault()}>
          {choices.map((choice, index) => (
            <div key={choice.isNew ? "\u0000new" : choice.path} id={`${id}-${index}`} role="option" aria-selected={!choice.isNew && choice.path === current}
              data-active={index === active || undefined} data-new={choice.isNew || undefined} data-rest={choice.startsRest || undefined}
              onMouseMove={() => { if (index !== active) setActive(index); }} onClick={() => choose(choice)}>
              {choice.isNew ? <>New folder “{choice.label}”</> : choice.label}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
