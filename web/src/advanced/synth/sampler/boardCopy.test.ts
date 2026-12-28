import {describe, expect, it} from 'vitest';
import {boardAction, boardCopy, cardCopy, sameSent, sendTime, usbSuits, workflow, type Progress} from './boardCopy.ts';

const sound = {name: 'Tape', assets: [{}], zones: [{}], performance: {values: [1]}};

describe('the editor’s sound against the HexBoard', () => {
  it('says a new sound is not on the board, and offers to play it there', () => {
    expect(boardCopy({connected: false, sound, working: 0})).toBe('offline');
    const state = boardCopy({connected: true, sound, working: 0});
    expect(state).toBe('unsent');
    expect(boardAction[state]).toBe('Try on HexBoard');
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
  const now = (over: Partial<Progress> = {}): Progress => ({recordings: 1, card: 'unsaved', folder: 'My sounds', name: 'Tape', usb: 'unsent', bytes: 192512, ...over});
  const states = (over?: Partial<Progress>) => workflow(now(over)).map(step => step.state);
  it('leads to the SD card, one step at a time', () => {
    expect(states({recordings: 0})).toEqual(['next', 'idle', 'idle', 'idle']);
    expect(states()).toEqual(['done', 'open', 'next', 'idle']);                    // Save it to the card.
    expect(states({card: 'saved'})).toEqual(['done', 'open', 'done', 'next']);     // Now play it on the board.
    expect(states({card: 'edited'})).toEqual(['done', 'open', 'next', 'idle']);    // Save it again.
    expect(workflow(now({card: 'saved'}))[2].note).toBe('Saved as My sounds/Tape');
    expect(workflow(now({card: 'saved'}))[3].note).toBe('Card in the HexBoard, then Synth > Synth presets > EmberTape > My sounds');
    expect(workflow(now({card: 'edited'}))[2].note).toBe('Changed since it was saved as My sounds/Tape');
  });
  it('offers USB only for a sound that sends in about two minutes', () => {
    expect(usbSuits(192512)).toBe(true); expect(usbSuits(1.5e6)).toBe(true);
    expect(usbSuits(2e6)).toBe(false); expect(usbSuits(4e6, 40000)).toBe(true); // A faster link, once one has been seen.
    expect(workflow(now())[3].note).toBe('Or try it over USB first, about 20 s');
    expect(workflow(now({usb: 'offline'}))[3].note).toBe('Or connect your HexBoard to try it over USB, about 20 s');
    expect(workflow(now({bytes: 7.6e6}))[3].note).toBe('From the card. Over USB this sound would take about 9 min');
    expect(states({usb: 'current'})).toEqual(['done', 'open', 'next', 'done']);    // Tried over USB; the card still keeps it.
    expect(workflow(now({usb: 'edited'}))[3].note).toBe('Changed since you sent it');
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
