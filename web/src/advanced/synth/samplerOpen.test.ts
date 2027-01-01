import {describe, expect, it, vi} from 'vitest';
import {openSampler, samplerProblemText, type SamplerProblem} from './samplerOpen.ts';

function board(problem?: SamplerProblem) {
  const calls: string[] = [];
  return {calls,
    stopAndWait: vi.fn(async () => { calls.push('stop'); }),
    start: vi.fn(async (instrument = 2) => { calls.push(`start ${instrument}`); if (instrument === 6 && problem) throw Error('EmberTape didn’t start'); return {} as never; }),
    samplerProblem: vi.fn(async () => { calls.push('ask'); return problem!; })};
}

describe('opening EmberTape on the board', () => {
  it('starts the sound there is', async () => {
    const client = board();
    expect(await openSampler(client, {state: 'playing', instrument: 7})).toBeUndefined();
    expect(client.calls).toEqual(['stop', 'start 6']);
  });
  it('goes back to the synth that was playing when there is no sound yet', async () => {
    const client = board('sound');
    expect(await openSampler(client, {state: 'playing', instrument: 7})).toBe('sound');
    expect(client.calls).toEqual(['stop', 'start 6', 'ask', 'start 7']);
  });
  it('leaves a stopped board stopped, and does not retry a missing EmberTape sound as the way back', async () => {
    for (const before of [{state: 'stopped', instrument: 7}, {state: 'playing', instrument: 6}]) {
      const client = board('card');
      expect(await openSampler(client, before)).toBe('card');
      expect(client.calls).toEqual(['stop', 'start 6', 'ask']);
    }
  });
  it('still reports a board that does not answer', async () => {
    const client = board('sound'); client.samplerProblem.mockRejectedValue(Error('The board did not reply.'));
    await expect(openSampler(client, {state: 'playing', instrument: 2})).rejects.toThrow('did not reply');
  });
  it('tells the player the reason, what the board is on, and what to do', () => {
    expect(samplerProblemText('sound', 'LunaWave')).toMatch(/no EmberTape sound to play yet\. It is still on LunaWave\. Build a sound here/);
    expect(samplerProblemText('choose', 'SkyBow')).toBe('Choose an EmberTape sound to play with Browse sounds. It is still on SkyBow. Or build a new one here.');
    expect(samplerProblemText('card')).toMatch(/can’t read its SD card\. Check that the card/);
    expect(samplerProblemText('start')).toMatch(/didn’t start\. Choose another/);
  });
});
