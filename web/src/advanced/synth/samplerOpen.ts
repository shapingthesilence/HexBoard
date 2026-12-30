import type {PhysicalSynthClient} from './client.ts';

/**
 * Why the board has no EmberTape sound playing: it has none, it has some and
 * none is chosen, its SD card cannot be read, or the sound is there and did not start.
 */
export type SamplerProblem = 'sound' | 'choose' | 'card' | 'start';
type Board = Pick<PhysicalSynthClient, 'stopAndWait' | 'start' | 'samplerProblem'>;

/**
 * Switches the board to EmberTape. A board with no sound to play goes back to the one it had, and
 * the reason is returned: the editor stays connected, since sending a sound is how it gets its
 * first. A board that does not answer still throws.
 */
export async function openSampler(client: Board, before: {state: string; instrument: number}): Promise<SamplerProblem | undefined> {
  await client.stopAndWait();
  try { await client.start(6); return undefined; }
  catch {
    const problem = await client.samplerProblem();
    if (before.state !== 'stopped' && before.instrument !== 6) await client.start(before.instrument);
    return problem;
  }
}

/** What to tell the player. `playing` is the synth the board stays on. */
export function samplerProblemText(problem: SamplerProblem, playing?: string): string {
  const stays = playing ? ` It is still on ${playing}.` : '';
  if (problem === 'card') return `Your HexBoard can’t read its SD card.${stays} Check that the card is all the way in, then try again. You can build a sound here in the meantime.`;
  if (problem === 'start') return `Your HexBoard has an EmberTape sound, but it didn’t start.${stays} Choose another with Browse sounds, or send one from here.`;
  if (problem === 'choose') return `Choose an EmberTape sound to play with Browse sounds.${stays} Or build a new one here.`;
  return `Your HexBoard has no EmberTape sound to play yet.${stays} Build a sound here, then put it on your HexBoard.`;
}
