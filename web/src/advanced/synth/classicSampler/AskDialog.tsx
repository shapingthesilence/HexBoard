import { useEffect, useId, useRef, type ReactNode } from "react";

/** A question that has to be answered first. Escape and Cancel change nothing. */
export function AskDialog({ title, children, actions, onCancel }: {
  title: string; children: ReactNode; actions: { label: string; kind?: "primary" | "warning"; onClick(): void }[]; onCancel(): void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    dialog.current?.showModal();
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={dialog} role="alertdialog" aria-labelledby={id} className="modalPanel stack cs-ask" onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <div><h3 id={id}>{title}</h3>{children}</div>
    <div className="row overwriteDialogActions">
      <button type="button" autoFocus onClick={onCancel}>Cancel</button>
      {actions.map(({ label, kind, onClick }) => <button type="button" key={label} className={kind} onClick={onClick}>{label}</button>)}
    </div>
  </dialog>;
}
