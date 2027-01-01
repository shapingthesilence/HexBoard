import { useState, type KeyboardEvent } from "react";

const STEPS: Record<string, number> = {
  ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10, Home: -Infinity, End: Infinity,
};

/** Makes a list or keyboard one stop for the Tab key, in which the arrow keys move. Each entry has its key in `data-entry`,
 *  and is a button or holds buttons and checkboxes. first: where Tab goes in until another entry had the focus. */
export function useOneTabStop(keys: readonly number[], first?: number) {
  const [last, setLast] = useState<number>();
  const stop = [last, first].find((key) => key !== undefined && keys.includes(key)) ?? keys[0];
  return {
    tabIndex: (key: number) => (key === stop ? 0 : -1),
    onFocus: (key: number) => () => setLast(key),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const from = (event.target as HTMLElement).closest<HTMLElement>("[data-entry]");
      const step = STEPS[event.key];
      if (!step || !from) return;
      event.preventDefault();
      const direction = Number.isFinite(step) ? Math.sign(step) : -Math.sign(step);
      let at = Math.max(0, Math.min(keys.length - 1, keys.indexOf(Number(from.dataset.entry)) + step));
      for (; at >= 0 && at < keys.length; at += direction) {
        const entry = event.currentTarget.querySelector<HTMLElement>(`[data-entry="${keys[at]}"]`);
        const next = entry === null || entry.matches("button") ? entry : entry.querySelector<HTMLElement>((event.target as HTMLElement).tagName);
        next?.focus();
        if (next && document.activeElement === next) return; // Otherwise it is disabled or hidden.
      }
    },
  };
}
