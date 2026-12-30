import {describe, expect, it} from 'vitest';
import {boardAction, boardCopy, boardLine, asksFirst, cardCopy, sameSent, sendTime, workflow, type Progress} from './boardCopy.ts';

const sound = {name: 'Tape', assets: [{}], zones: [{}], performance: {values: [1]}};

describe('the editor’s sound against the HexBoard', () => {
  it('says a new sound is not on the board, and offers to send it', () => {
    expect(boardCopy({connected: false, sound, source: 0})).toBe('offline');
    const state = boardCopy({connected: true, sound, source: 0});
    expect(state).toBe('unsent');
    expect(boardAction[state]).toBe('Send to HexBoard');
  });
  it('knows the sent sound until it is edited', () => {
    expect(boardCopy({connected: true, sound, sent: sound, playing: 0, source: 0})).toBe('current');
    const edited = {...sound, name: 'Tape 2'};
    expect(boardCopy({connected: true, sound: edited, sent: sound, playing: 0, source: 0})).toBe('edited');
    expect(boardAction.edited).toBe('Send changes');
  });
  it('does not ask to send what the Performance row already changed on the board', () => {
    const arp = {...sound, performance: {values: [2]}, velocityEngine: 1, preparedSource: undefined};
    expect(sameSent(sound, arp)).toBe(true);
    expect(boardCopy({connected: true, sound: arp, sent: sound, playing: 0, source: 0})).toBe('current');
  });
  it('offers to play it again after the player picks another sound on the board, or stops it', () => {
    expect(boardCopy({connected: true, sound, sent: sound, playing: 7, source: 0})).toBe('unsent');
    expect(boardCopy({connected: true, sound, sent: sound, source: 0})).toBe('unsent');
  });
  const now = (over: Partial<Progress> = {}): Progress => ({recordings: 1, card: 'unsaved', folder: 'My sounds', name: 'Tape', usb: 'unsent', bytes: 192512, ...over});
  const states = (over?: Partial<Progress>) => workflow(now(over)).map(step => step.state);
  const ways = (over?: Partial<Progress>) => workflow(now(over))[2].ways!;
  it('ends with one step that has two ways, and either one finishes it', () => {
    expect(states({recordings: 0})).toEqual(['next', 'idle', 'idle']);
    expect(states()).toEqual(['done', 'open', 'next']);
    expect(ways().map(way => way.id)).toEqual(['card', 'usb']);
    expect(states({card: 'saved'})).toEqual(['done', 'open', 'done']);
    expect(states({usb: 'current'})).toEqual(['done', 'open', 'done']);
    expect(ways({usb: 'current'}).map(way => way.done)).toEqual([false, true]);
    expect(states({card: 'edited'})).toEqual(['done', 'open', 'next']);
    expect(states({usb: 'edited'})).toEqual(['done', 'open', 'next']);
  });
  it('says where the sound is stored, whichever way it went', () => {
    expect(workflow(now())[2].note).toBe('Choose either way. Both store it as My sounds/Tape.');
    const before = {folder: 'Tapes', name: 'Old'};
    expect(ways({card: 'edited', carded: before})[0].note).toBe('Changed since it was saved as Tapes/Old');
    expect(ways({usb: 'current', sent: before})[1].note).toBe('Stored on the HexBoard as Tapes/Old, and playing');
    expect(ways({card: 'saved'})[0].note).toBe('Saved as My sounds/Tape. Put the card in the HexBoard, then Synth > Synth presets > My sounds');
    expect(ways({card: 'edited'})[0].note).toBe('Changed since it was saved as My sounds/Tape');
    expect(ways({usb: 'current'})[1].note).toBe('Stored on the HexBoard as My sounds/Tape, and playing');
    expect(ways({usb: 'edited'})[1].note).toBe('Changed since you sent it. The board still has the earlier version');
  });
  it('offers USB for every size with its time, and asks first about a send that takes a while', () => {
    expect(asksFirst(192512)).toBe(false); expect(asksFirst(1.1e6)).toBe(false);
    expect(asksFirst(1.5e6)).toBe(true); expect(asksFirst(98e6)).toBe(true);
    expect(asksFirst(3e6, 42000)).toBe(false); expect(asksFirst(4e6, 42000)).toBe(true); // Faster USB.
    expect(ways()[1].note).toBe('Takes about 20 s, then the HexBoard plays it.');
    expect(ways({bytes: 7.6e6})[1].note).toMatch(/^Takes about 9 min,/);
    expect(ways({bytes: 3.3e6, rate: 42000})[1].note).toMatch(/^Takes about 1 min,/);
    expect(ways({usb: 'offline'})[1].note).toMatch(/^Connect your HexBoard first\. Takes about 20 s,/);
    expect(ways({usb: 'offline', bytes: undefined})[1].note).toMatch(/^Connect your HexBoard first\. The HexBoard plays/);
  });
  it('gives the toolbar the way that was used', () => {
    const line = (over: Partial<Progress> = {}) => boardLine(workflow(now(over)), now(over));
    expect(line()).toBe('Put it on your HexBoard, either way:');
    expect(line({usb: 'current', card: 'edited'})).toMatch(/^Stored on/); expect(line({card: 'saved', usb: 'edited'})).toMatch(/^Saved as/);
    expect(line({usb: 'edited'})).toMatch(/earlier version$/);
  });
  it('says how long a send will take', () => {
    expect(sendTime(94208)).toBe('about 15 s');        // Measured on a board: 12.9 s.
    expect(sendTime(192512)).toBe('about 20 s');       // Measured: 16 to 20 s.
    expect(sendTime(7.6e6)).toBe('about 9 min');
    expect(sendTime(98e6)).toBe('about 1.9 hours');
    expect(sendTime(7.6e6, 40000)).toBe('about 3 min');
  });
  it('knows the card’s copy until the sound is edited', () => {
    expect(cardCopy(sound)).toBe('unsaved'); expect(cardCopy(sound, sound)).toBe('saved');
    expect(cardCopy({...sound, name: 'Tape 2'}, sound)).toBe('edited');
    expect(cardCopy({...sound, performance: {values: [2]}}, sound)).toBe('saved');
  });
});
