// Playing a sound from the computer's keyboard.


const auditionKeyMap = [
  { key: "a", offset: 0 },
  { key: "w", offset: 1 },
  { key: "s", offset: 2 },
  { key: "e", offset: 3 },
  { key: "d", offset: 4 },
  { key: "f", offset: 5 },
  { key: "t", offset: 6 },
  { key: "g", offset: 7 },
  { key: "y", offset: 8 },
  { key: "h", offset: 9 },
  { key: "u", offset: 10 },
  { key: "j", offset: 11 },
  { key: "k", offset: 12 },
  { key: "o", offset: 13 },
  { key: "l", offset: 14 },
  { key: "p", offset: 15 },
  { key: ";", offset: 16 },
  { key: "'", offset: 17 }
] as const;

export const auditionKeyRows = [auditionKeyMap.slice(0, 13)] as const;

export function midiNoteLabel(note: number): string {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const octave = Math.floor(note / 12) - 1;
  return `${names[note % 12]}${octave}`;
}

export function auditionNoteFromKey(key: string, octave: number): number | null {
  const mapping = auditionKeyMap.find((entry) => entry.key === key.toLowerCase());
  if (!mapping) {
    return null;
  }
  return (octave + 1) * 12 + mapping.offset;
}

export function eventTargetAcceptsText(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable
    || target.tagName === "INPUT"
    || target.tagName === "TEXTAREA"
    || target.tagName === "SELECT";
}
