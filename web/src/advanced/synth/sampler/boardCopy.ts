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
  offline: 'Play on HexBoard',
  unsent: 'Play on HexBoard',
  current: 'On HexBoard',
  edited: 'Update HexBoard',
};

/** What step three says under its button. */
export const boardNote: Record<BoardCopy, string> = {
  offline: 'Connect your HexBoard in Sync first',
  unsent: 'Not on your HexBoard yet',
  current: 'Your HexBoard is playing it, as Saved sampler patch',
  edited: 'Changed since it was sent',
};

export type StepState = 'done' | 'next' | 'open' | 'idle';
export interface Step {id: 'add' | 'shape' | 'play' | 'save'; title: string; note: string; state: StepState}

/** Why the sampler has steps at all, where the synths have none. */
export const workflowLead = 'An EmberTape sound is built here, then sent. Your HexBoard plays the sound you last sent, not each edit.';

/**
 * The way from recordings to a sound on the board, and where the player is on it. `next` is the one
 * step to take now; `open` is work that goes on as long as the player likes.
 */
export function workflow(copy: BoardCopy, recordings: number): Step[] {
  const started = recordings > 0, sendable = started && (copy === 'unsent' || copy === 'edited');
  return [
    {id: 'add', title: 'Add recordings or sound file', note: 'WAV recordings, a SoundFont or SFZ', state: started ? 'done' : 'next'},
    {id: 'shape', title: 'Shape it', note: 'Sample, Map and Sound below. The keys at the bottom play it through this computer.', state: started ? 'open' : 'idle'},
    {id: 'play', title: boardAction[copy], note: started ? boardNote[copy] : 'Sends the sound and switches the board to it', state: sendable ? 'next' : started && copy === 'current' ? 'done' : 'idle'},
    {id: 'save', title: 'Save / export…', note: 'A named copy in the board’s library, or a file', state: 'idle'},
  ];
}
