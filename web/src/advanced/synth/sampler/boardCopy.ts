/** Where the sound in the editor stands against the HexBoard: what the player is told, and what the button offers. */
export type BoardCopy = 'offline' | 'unsent' | 'current' | 'edited';

type Sound = object;
// The Performance row changes these on the board as they are edited: they need no sending.
const live = new Set(['performance', 'velocityEngine', 'dynamicJi', 'preparedSource']);

/** Whether two states of the editor's sound would send the same recordings, regions and sound settings. */
export function sameSent(a: Sound, b: Sound): boolean {
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(key => live.has(key) || x[key] === y[key]);
}

/**
 * `sent` is the sound as it last went to the board and `source` the number the board lists it
 * under; `playing` is the sound the board reports it is playing: a player who picks another sound
 * on the board is no longer hearing this one.
 */
export function boardCopy(now: {connected: boolean; sound: Sound; sent?: Sound; playing?: number; source?: number}): BoardCopy {
  if (!now.connected) return 'offline';
  if (!now.sent || now.source === undefined || now.playing !== now.source) return 'unsent';
  return sameSent(now.sent, now.sound) ? 'current' : 'edited';
}

export const boardAction: Record<BoardCopy, string> = {
  offline: 'Send to HexBoard',
  unsent: 'Send to HexBoard',
  current: 'Sent to HexBoard',
  edited: 'Send changes',
};

/**
 * Bytes a second over USB, before this browser has seen a send of its own, and the seconds the board
 * then takes to start the sound. On a board with firmware 1.0.14 (2026-12-30) the ordinary way, the
 * MIDI link, sent about 23,800 a second and faster USB, the serial port, 42,800; an earlier board and
 * bridge gave the MIDI link 14,000, so its estimate stays on the slow side.
 */
export const usualSendRate = 14000, usualFastRate = 42000, startSeconds = 6;
export const sendSeconds = (bytes: number, bytesPerSecond = usualSendRate) => bytes / Math.max(1000, bytesPerSecond) + startSeconds;

/** Seconds in words: "about 20 s", "about 9 min", "about 2 hours". */
export function roughly(seconds: number): string {
  if (seconds < 55) return `about ${Math.max(10, Math.round(seconds / 5) * 5)} s`;
  if (seconds < 3300) return `about ${Math.round(seconds / 60)} min`;
  const hours = seconds / 3600;
  return `about ${hours < 10 ? hours.toFixed(1).replace(/\.0$/, '') : Math.round(hours)} ${hours < 1.05 ? 'hour' : 'hours'}`;
}
/** How long a send will take, in words. */
export const sendTime = (bytes: number, bytesPerSecond = usualSendRate) => roughly(sendSeconds(bytes, bytesPerSecond));
/** Any size may be sent. One that takes longer than this is asked about first, with its time. */
export const askSeconds = 90;
export const asksFirst = (bytes: number, bytesPerSecond = usualSendRate) => sendSeconds(bytes, bytesPerSecond) > askSeconds;

/** Where the editor's sound stands against the copy last saved to the SD card. */
export type CardCopy = 'unsaved' | 'saved' | 'edited';
export function cardCopy(sound: object, saved?: object): CardCopy {
  return !saved ? 'unsaved' : sameSent(saved, sound) ? 'saved' : 'edited';
}

export type StepState = 'done' | 'next' | 'open' | 'idle';
/** One of the two ways onto the board. Either is enough. */
export interface Way {id: 'card' | 'usb'; title: string; note: string; done: boolean}
export interface Step {id: 'add' | 'shape' | 'board'; title: string; note: string; state: StepState; ways?: Way[]}

/** Why the sampler has steps at all, where the synths have none. */
export const workflowLead = 'An EmberTape sound is built here, then put on the HexBoard to stay. Edits do not reach the board as you make them.';

export interface Location {folder: string; name: string}
export interface Progress {
  recordings: number;
  /** Where either way will put the sound, and where the copies made so far went. */
  folder: string; name: string; carded?: Location; sent?: Location;
  card: CardCopy;
  /** The copy sent over USB, the sound's size, and the rate the last send achieved. */
  usb: BoardCopy; bytes?: number; rate?: number;
}

/**
 * The way from recordings to a sound on the board, and where the player is on it. `next` is the one
 * step to take now; `open` is work that goes on as long as the player likes. The last step has two
 * ways, the SD card or USB: either one finishes it, and the sound stays on the board.
 */
export function workflow(now: Progress): Step[] {
  const started = now.recordings > 0, path = ({folder, name}: Location) => `${folder}/${name}`, saved = now.carded ?? now, there = now.sent ?? now;
  const time = now.bytes === undefined ? '' : sendTime(now.bytes, now.rate);
  const carded = now.card === 'saved', sent = now.usb === 'current';
  const card: Way = {id: 'card', title: 'With the SD card', done: carded,
    note: carded ? `Saved as ${path(saved)}. Put the card in the HexBoard, then Synth > Synth presets > ${saved.folder}`
      : now.card === 'edited' ? `Changed since it was saved as ${path(saved)}` : 'Put the card in this computer. The sound goes into its sampler folder.'};
  const usb: Way = {id: 'usb', title: 'Over USB', done: sent,
    note: sent ? `Stored on the HexBoard as ${path(there)}, and playing`
      : now.usb === 'edited' ? 'Changed since you sent it. The board still has the earlier version'
      : `${now.usb === 'offline' ? 'Connect your HexBoard first. ' : ''}${started && time ? `Takes ${time}, then the HexBoard plays it.` : 'The HexBoard plays it as soon as it arrives.'}`};
  return [
    {id: 'add', title: 'Add recordings or sound file', note: 'WAV recordings, a SoundFont or SFZ', state: started ? 'done' : 'next'},
    {id: 'shape', title: 'Shape it', note: 'Sample, Map and Sound below. The keys at the bottom play it through this computer.', state: started ? 'open' : 'idle'},
    {id: 'board', title: 'Put it on your HexBoard', note: started ? `Choose either way. Both store it as ${path(now)}.` : 'Choose either way. The sound stays on the board.', ways: [card, usb],
      state: !started ? 'idle' : carded || sent ? 'done' : 'next'},
  ];
}

/** Where things stand in one line, for the toolbar while the steps are put away. */
export function boardLine([, , {ways = []}]: Step[], now: Pick<Progress, 'card' | 'usb'>): string {
  const [card, usb] = ways;
  return now.usb === 'current' ? usb.note : now.card === 'saved' ? card.note : now.usb === 'edited' ? usb.note : now.card === 'edited' ? card.note
    : 'Put it on your HexBoard, either way:';
}
