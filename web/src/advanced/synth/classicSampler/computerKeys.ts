const COMPUTER_KEYS = "awsedftgyhujkolp;";
const TYPING = 'input:not([type="range"],[type="checkbox"],[type="radio"]),textarea,select,[contenteditable="true"]';

/** What the keys of the computer do. */
export interface ComputerKeys {
  /** The note of a key, counted from A. */
  keyAt(index: number): number | undefined;
  onPress(holder: string, key: number): void;
  onRelease(holder: string): void;
  onStop(): void;
}

/** Plays from the computer's keys until the returned function is called. keys: what they do now. It may change while a key
 *  is held, and the note goes on. */
export function playComputerKeys(window: Pick<Window, "addEventListener" | "removeEventListener">, keys: () => ComputerKeys): () => void {
  const held = new Set<string>();
  const down = (event: KeyboardEvent) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if ((event.target as HTMLElement | null)?.closest?.(TYPING) || globalThis.document?.querySelector('dialog[open],[aria-modal="true"]')) return;
    const index = COMPUTER_KEYS.indexOf(event.key.toLowerCase());
    const key = index < 0 ? undefined : keys().keyAt(index);
    if (key === undefined) return;
    event.preventDefault();
    held.add(event.code);
    keys().onPress(`computer ${event.code}`, key);
  };
  const up = (event: KeyboardEvent) => { if (held.delete(event.code)) keys().onRelease(`computer ${event.code}`); };
  const stop = () => { held.clear(); keys().onStop(); };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", stop);
  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", stop);
    for (const code of held) keys().onRelease(`computer ${code}`);
  };
}
