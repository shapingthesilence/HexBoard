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

export const boardNote: Record<BoardCopy, string> = {
  offline: 'This sound is in Sync only. Connect your HexBoard to play it there; the keys below play it through this computer.',
  unsent: 'Not on your HexBoard yet. Play on HexBoard sends this sound and switches the board to it.',
  current: 'Your HexBoard is playing this sound, listed there as Saved sampler patch until you send another. Save / export… keeps a named copy.',
  edited: 'Changed since it was sent. Update HexBoard to hear the changes on the board.',
};
