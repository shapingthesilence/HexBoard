import {describe, expect, it} from 'vitest';
import {boardBusy} from './client.ts';
import {afterAnswer, afterFailure, expires, noMessages} from './rowMessages.ts';

describe('what the Performance row says', () => {
  it('waits, without a fault, while the board loads a sound', () => {
    const loading = afterFailure(noMessages, boardBusy, true);
    expect(loading).toEqual({error: '', fromRead: false, waiting: true});
    expect(afterAnswer(loading)).toEqual(noMessages);
  });
  it('drops a failed read’s message at the next read that works', () => {
    const lost = afterFailure(noMessages, 'The board did not reply. Reconnect to retry.', true);
    expect(lost.error).toMatch(/did not reply/);
    expect(expires(lost)).toBe(false); // It still holds until the board answers.
    expect(afterAnswer(lost)).toEqual(noMessages);
  });
  it('keeps a refused change’s message through later reads, and lets it expire', () => {
    const refused = afterFailure(noMessages, 'Release the keys before switching Arp on/off.', false);
    expect(afterAnswer(refused)).toBe(refused);
    expect(expires(refused)).toBe(true);
    // The board refusing the change itself while it loads is told to the player: the change did not happen.
    expect(afterFailure(noMessages, boardBusy, false).error).toBe(boardBusy);
  });
  it('keeps a refused change’s message while the board then loads', () => {
    const refused = afterFailure(noMessages, 'Release the keys.', false), loading = afterFailure(refused, boardBusy, true);
    expect(loading).toEqual({error: 'Release the keys.', fromRead: false, waiting: true});
    expect(afterAnswer(loading)).toEqual({error: 'Release the keys.', fromRead: false, waiting: false});
  });
});
