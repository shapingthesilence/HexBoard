import {describe, expect, it} from 'vitest';
import {boardAction, boardCopy, boardNote, sameSent, workflow} from './boardCopy.ts';

const sound = {name: 'Tape', assets: [{}], zones: [{}], performance: {values: [1]}};

describe('the editor’s sound against the HexBoard', () => {
  it('says a new sound is not on the board, and offers to play it there', () => {
    expect(boardCopy({connected: false, sound, working: 0})).toBe('offline');
    const state = boardCopy({connected: true, sound, working: 0});
    expect(state).toBe('unsent');
    expect(boardAction[state]).toBe('Play on HexBoard');
    expect(boardNote[state]).toMatch(/Not on your HexBoard yet/);
  });
  it('knows the sent sound until it is edited', () => {
    expect(boardCopy({connected: true, sound, sent: sound, playing: 0, working: 0})).toBe('current');
    const edited = {...sound, name: 'Tape 2'};
    expect(boardCopy({connected: true, sound: edited, sent: sound, playing: 0, working: 0})).toBe('edited');
    expect(boardAction.edited).toBe('Update HexBoard');
  });
  it('does not ask to send what the Performance row already changed on the board', () => {
    const arp = {...sound, performance: {values: [2]}, velocityEngine: 1, preparedSource: undefined};
    expect(sameSent(sound, arp)).toBe(true);
    expect(boardCopy({connected: true, sound: arp, sent: sound, playing: 0, working: 0})).toBe('current');
  });
  it('offers to play it again after the player picks another sound on the board, or stops it', () => {
    expect(boardCopy({connected: true, sound, sent: sound, playing: 7, working: 0})).toBe('unsent');
    expect(boardCopy({connected: true, sound, sent: sound, working: 0})).toBe('unsent');
  });
  it('shows one next step from an empty editor to a sound on the board', () => {
    const states = (copy: Parameters<typeof workflow>[0], recordings: number) => workflow(copy, recordings).map(step => step.state);
    expect(states('unsent', 0)).toEqual(['next', 'idle', 'idle', 'idle']); // Nothing to send yet.
    expect(states('unsent', 1)).toEqual(['done', 'open', 'next', 'idle']);
    expect(states('current', 1)).toEqual(['done', 'open', 'done', 'idle']);
    expect(states('edited', 1)).toEqual(['done', 'open', 'next', 'idle']);
    expect(states('offline', 1)).toEqual(['done', 'open', 'idle', 'idle']); // No board to send to: shaping goes on.
    expect(workflow('edited', 1)[2]).toMatchObject({title: 'Update HexBoard', note: 'Changed since it was sent'});
    expect(workflow('offline', 1)[2].note).toMatch(/Connect your HexBoard/);
  });
});
