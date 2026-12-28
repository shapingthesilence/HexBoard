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
 * `sent` is the sound as it last went to the board's working slot, `playing` the sound the board
 * reports it is playing and `working` that slot's number: a player who picks another sound on the
 * board is no longer hearing this one.
 */
export function boardCopy(now: {connected: boolean; sound: Sound; sent?: Sound; playing?: number; working: number}): BoardCopy {
  if (!now.connected) return 'offline';
  if (!now.sent || now.playing !== now.working) return 'unsent';
  return sameSent(now.sent, now.sound) ? 'current' : 'edited';
}

export const boardAction: Record<BoardCopy, string> = {
  offline: 'Try on HexBoard',
  unsent: 'Try on HexBoard',
  current: 'On HexBoard',
  edited: 'Update HexBoard',
};

/**
 * Sending goes over the board's USB MIDI link. On a HexBoard with firmware 1.0.12 a send measured
 * about 14,000 bytes a second, then about six seconds for the board to start the sound; the editor
 * replaces the rate with what its own last send achieved.
 */
export const usualSendRate = 14000, startSeconds = 6;

/** How long a send will take, in words: "about 20 s", "about 9 min", "about 2 hours". */
export function sendTime(bytes: number, bytesPerSecond = usualSendRate): string {
  const seconds = bytes / Math.max(1000, bytesPerSecond) + startSeconds;
  if (seconds < 55) return `about ${Math.max(10, Math.round(seconds / 5) * 5)} s`;
  if (seconds < 3300) return `about ${Math.round(seconds / 60)} min`;
  const hours = seconds / 3600;
  return `about ${hours < 10 ? hours.toFixed(1).replace(/\.0$/, '') : Math.round(hours)} ${hours < 1.05 ? 'hour' : 'hours'}`;
}
/** USB is for a quick try of a small sound: one that sends in about two minutes. Anything larger goes by card. */
export const usbSeconds = 120;
export const usbSuits = (bytes: number, bytesPerSecond = usualSendRate) => bytes / Math.max(1000, bytesPerSecond) + startSeconds <= usbSeconds;

/** Where the editor's sound stands against the copy last saved to the SD card. */
export type CardCopy = 'unsaved' | 'saved' | 'edited';
export function cardCopy(sound: object, saved?: object): CardCopy {
  return !saved ? 'unsaved' : sameSent(saved, sound) ? 'saved' : 'edited';
}

export type StepState = 'done' | 'next' | 'open' | 'idle';
export interface Step {id: 'add' | 'shape' | 'card' | 'play'; title: string; note: string; state: StepState}

/** Why the sampler has steps at all, where the synths have none. */
export const workflowLead = 'An EmberTape sound is built here, then saved to the HexBoard’s SD card. Edits do not reach the board as you make them.';

export interface Progress {
  recordings: number;
  /** The copy on the card, and where it went. */
  card: CardCopy; folder: string; name: string;
  /** The copy sent over USB, the sound's size, and the rate the last send achieved. */
  usb: BoardCopy; bytes?: number; rate?: number;
}

/**
 * The way from recordings to a sound on the board, and where the player is on it. `next` is the one
 * step to take now; `open` is work that goes on as long as the player likes. The card is the way
 * for every sound; a small one can also be tried over USB without leaving the chair.
 */
export function workflow(now: Progress): Step[] {
  const started = now.recordings > 0, where = `${now.folder}/${now.name}`;
  const small = now.bytes !== undefined && usbSuits(now.bytes, now.rate), time = now.bytes === undefined ? '' : sendTime(now.bytes, now.rate);
  const menu = `Synth > Synth presets > EmberTape > ${now.folder}`;
  const play = !started ? 'On the board, under Synth > Synth presets > EmberTape'
    : now.usb === 'current' ? 'Your HexBoard is playing it, as Saved sampler patch'
    : now.card === 'saved' ? `Card in the HexBoard, then ${menu}${now.usb === 'edited' ? '. The board still plays the version you sent earlier' : ''}`
    : now.usb === 'edited' ? 'Changed since you sent it'
    : small ? (now.usb === 'offline' ? `Or connect your HexBoard to try it over USB, ${time}` : `Or try it over USB first, ${time}`)
    : `From the card. Over USB this sound would take ${time}`;
  return [
    {id: 'add', title: 'Add recordings or sound file', note: 'WAV recordings, a SoundFont or SFZ', state: started ? 'done' : 'next'},
    {id: 'shape', title: 'Shape it', note: 'Sample, Map and Sound below. The keys at the bottom play it through this computer.', state: started ? 'open' : 'idle'},
    {id: 'card', title: 'Save to SD card…', state: !started ? 'idle' : now.card === 'saved' ? 'done' : 'next',
      note: now.card === 'saved' ? `Saved as ${where}` : now.card === 'edited' ? `Changed since it was saved as ${where}` : 'Put the card in this computer. The sound goes into its sampler folder.'},
    {id: 'play', title: 'Play it on your HexBoard', note: play, state: !started ? 'idle' : now.usb === 'current' ? 'done' : now.card === 'saved' ? 'next' : 'idle'},
  ];
}
