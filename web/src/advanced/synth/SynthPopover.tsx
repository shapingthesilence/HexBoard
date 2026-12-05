import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

/** A modal pop-up over the editor: Escape or a press outside closes it, Tab
 * stays inside, and focus returns to where it was. It is drawn at the editor's
 * root, above the sticky toolbar and side column, wherever it is opened from. */
export function SynthPopover({title, className = '', actions, onClose, children}: {title: string; className?: string; actions?: ReactNode; onClose: () => void; children: ReactNode}) {
  const anchor = useRef<HTMLSpanElement>(null), dialog = useRef<HTMLDivElement>(null), [host, setHost] = useState<Element>();
  useLayoutEffect(() => { setHost(anchor.current?.closest('.physical-editor') ?? document.body); }, []);
  useEffect(() => { if (!host) return; const old = document.activeElement as HTMLElement | null; dialog.current?.focus(); return () => old?.focus(); }, [host]);
  return <><span ref={anchor} hidden/>{host && createPortal(<div className="synth-popover-backdrop" onPointerDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={dialog} className={`synth-popover ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key !== 'Tab') return;
      const nodes = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,[tabindex="0"]');
      if (!nodes?.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }}>
      <header><strong>{title}</strong>{actions}<button type="button" aria-label={`Close ${title}`} onClick={onClose}>×</button></header>
      {children}
    </div>
  </div>, host)}</>;
}
