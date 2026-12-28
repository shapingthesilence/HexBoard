import {boardBusy} from './client.ts';

/** What the Performance row is telling the player: a message, where it came from, and whether the board is loading. */
export interface RowMessages {error: string; fromRead: boolean; waiting: boolean}
export const noMessages: RowMessages = {error: '', fromRead: false, waiting: false};

/** How long a message about one refused change stays. */
export const errorSeconds = 8;

/**
 * A request failed. A read the board refused while it loads a sound is no fault:
 * the row waits and asks again, and whatever it was saying stays as it was.
 */
export function afterFailure(now: RowMessages, message: string, reading: boolean): RowMessages {
  if (reading && message === boardBusy) return {...now, waiting: true};
  return {error: message, fromRead: reading, waiting: now.waiting && reading};
}

/** The board answered a read: it is not loading, and a message about a failed read no longer holds. */
export function afterAnswer(now: RowMessages): RowMessages {
  if (!now.waiting && !now.fromRead) return now;
  return {error: now.fromRead ? '' : now.error, fromRead: false, waiting: false};
}

/** A message about one refused change goes by itself; one about a failed read stays until a read works. */
export const expires = (now: RowMessages) => !!now.error && !now.fromRead;
