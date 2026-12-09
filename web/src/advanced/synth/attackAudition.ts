import {attackPitchCents, attackRootHz, builtInAttackRootHz} from './wavetableAttack.ts';

/** Hearing an attack on its own, in the browser, at the pitch the board would
 * play it on middle C. It needs no connection, so the Pitch knob can be set by
 * ear against a reference before the sound is on the board. */
const boardRate = 44100;
/** The built-in click, tonal pop and air puff, generated as the board does
 * (Advanced wavetable_engine.cpp, buildSources). */
export function builtInAttack(shape: number): Float32Array {
  const lengths = [1824, 704, 1792], length = lengths[shape] ?? lengths[0], pcm = new Float32Array(length);
  let random = 0x2545f491, smooth = 0;
  const noise = () => { random = (random ^ (random << 13)) >>> 0; random = (random ^ (random >>> 17)) >>> 0; random = (random ^ (random << 5)) >>> 0; return (random | 0) / 2147483648; };
  // One noise stream feeds the click and the air puff in turn, as on the board.
  for (let i = 0; i < 1824; ++i) {
    const t = i / boardRate, click = noise() * Math.exp(-t / .004);
    smooth += .25 * (noise() - smooth);
    if (i >= length) continue;
    pcm[i] = shape === 1 ? Math.exp(-t / .0015) * Math.sin(2 * Math.PI * 900 * t) : shape === 2 ? (t < .04 ? 52000 / 29000 * smooth * Math.sin(Math.PI * t / .04) : 0) : click;
  }
  return pcm;
}
/** Playback speed on a note: Pitch always applies; Follow note also tracks the
 * note from the sample's root (middle C, or a built-in attack's own pitch). */
export function attackPlaybackRatio(pitchWord: number, follow: boolean, shape: number, noteHz = attackRootHz) {
  const root = shape < 3 ? builtInAttackRootHz[shape] : attackRootHz;
  return 2 ** (attackPitchCents(pitchWord) / 1200) * (follow ? noteHz / root : 1);
}

let context: AudioContext | undefined, playing: AudioBufferSourceNode | undefined;
/** Stops whatever `auditionAttack` is playing. */
export function stopAudition() {
  try { playing?.stop(); } catch { /* Already finished. */ }
  playing = undefined;
}
/** Plays PCM once; a second call replaces the first. `channels` are -1…1 floats.
 * Resolves with the playing source, whose `ended` event marks the end. */
export async function auditionAttack(channels: Float32Array[], rate: number, ratio: number) {
  context ??= new AudioContext();
  if (context.state === 'suspended') await context.resume();
  stopAudition();
  const buffer = context.createBuffer(channels.length, channels[0].length, rate);
  channels.forEach((channel, i) => buffer.getChannelData(i).set(channel));
  const source = context.createBufferSource(), gain = context.createGain();
  source.buffer = buffer; source.playbackRate.value = Math.max(.05, Math.min(16, ratio)); gain.gain.value = .7;
  source.connect(gain).connect(context.destination); source.start();
  playing = source;
  return source;
}
/** Interleaved 16-bit PCM to one float array per channel. */
export function pcmChannels(frames: ArrayLike<number>, channels: 1 | 2): Float32Array[] {
  return Array.from({length: channels}, (_, ch) => Float32Array.from({length: frames.length / channels}, (_, i) => frames[i * channels + ch] / 32768));
}
/** The part of a recording that plays, as the board takes it (Advanced
 * WavetableSynth::attackRegion): its first frame and how many, at least two. */
export function attackRegion(startWord: number, lengthWord: number, frames: number) {
  if (frames < 2) return {start: 0, frames};
  const start = Math.min(frames - 2, Math.floor(startWord * frames / 65536));
  const count = Math.max(2, Math.min(frames - start, Math.floor((lengthWord * frames + 65535) / 65536)));
  return {start, frames: count};
}
/** One float array per channel as the attack plays: its part of the recording,
 * reversed if asked, with linear fades in playing order (fade words are
 * eighths of a frame, at most that part) and its gain (signed, 1/1024 dB),
 * as the board bakes them when the sound loads. */
export function shapedAttack(channels: Float32Array[], words: {start: number; length: number; fadeIn: number; fadeOut: number; reverse: boolean; gain?: number}) {
  const region = attackRegion(words.start, words.length, channels[0]?.length ?? 0), span = Math.max(1, region.frames - 1);
  const fadeIn = Math.min(span, words.fadeIn / 8), fadeOut = Math.min(span, words.fadeOut / 8);
  const gain = 10 ** ((((words.gain ?? 0) << 16) >> 16) / 1024 / 20);
  return channels.map(channel => Float32Array.from({length: region.frames}, (_, i) => {
    const at = words.reverse ? region.start + region.frames - 1 - i : region.start + i;
    let fade = 1;
    if (fadeIn > 0) fade = Math.min(fade, i / fadeIn);
    if (fadeOut > 0) fade = Math.min(fade, (span - i) / fadeOut);
    return channel[at] * Math.max(0, fade) * gain;
  }));
}

