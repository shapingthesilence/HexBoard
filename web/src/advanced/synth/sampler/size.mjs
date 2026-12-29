import {motionSettings, pitchBound} from './motion.mjs';
import {storedJi} from '../jiSettings.mjs';
import {needsFalls,needsGroups} from './moreRecords.mjs';

const rate = 44100, page = 4096, taps = 24;
/**
 * The board's sound memory, in 4 KiB pages. Its cache has been granted 2,015 pages for every
 * measured sound up to 28 MB and about 1,820 near 220 MB, and the exact number depends on what
 * else holds memory, so both promises keep a margin: a sound of `memoryPages` or fewer is held
 * whole, and a larger one must fit the start of every recording, plus the room the board
 * reserves for reading ahead, in `streamPages`.
 */
export const memoryPages = 1900, streamPages = 1800;
// The start the board keeps of one recording: a quarter second of sound (an eighth in stereo) at the
// fastest rate its regions play it, as src/sampler/stream_cache.h works it out.
const startPages = (channels, speed) =>
  Math.ceil((Math.ceil(rate * (0.25 / channels) * Math.max(1, Math.min(2, speed))) + taps) * channels * 2 / page);
const align = (n, q) => Math.ceil(n / q) * q;

/**
 * The size an Advanced sound file will have, worked out from the recordings'
 * lengths and the map alone: the same arithmetic as preparePatch, without its
 * filtering, so it is ready as the player edits. A recording played more than
 * about ten semitones above its pitch gets a shorter copy for those keys, which
 * is why a wide key range costs more than the recording itself.
 */
export function soundSize(patch) {
  const globalMotion = motionSettings(patch.motion), hasMotion = !!patch.motion || !!patch.zones?.some(z => z.motion);
  const zones = patch.zones ?? patch.assets.map((_, asset) => ({asset}));
  let audio = 0, pages = 0, recordings = 0, regions = 0, copies = 0, starts = 0, reserve = 512;
  patch.assets.forEach((a, index) => {
    const mine = zones.filter(z => z.asset === index);
    if (!mine.length) return;
    const source = (a.end ?? a.channels[0].length) - (a.start ?? 0), looped = a.mode === 1 || a.mode === 3;
    const loopSource = looped ? a.loopEnd - a.loopStart : 0;
    // A loop is rounded to whole frames at 44.1 kHz, and the rest of the recording follows its scale.
    const loop = looped ? Math.max(1, Math.round(loopSource * rate / a.rate)) : 0, scale = looped ? loop / loopSource : rate / a.rate;
    const frames = Math.max(Math.round(source * scale), looped ? Math.round(a.loopStart * scale) + loop : 0);
    const high = z => z.highMidi ?? 127.5, covered = new Map(mine.map(z => [z, z.lowMidi ?? -0.5]));
    for (let level = 0; level < 12; level++) {
      const factor = level === 0 ? 1 : looped ? Math.max(1, Math.ceil(loop / 2 ** level)) / loop : 2 ** -level;
      const shift = -12 * Math.log2(factor);
      let used = 0, speed = 0;
      for (const z of mine) {
        const track = z.fixed ? 0 : (z.keyTrack ?? 1), bound = pitchBound(hasMotion ? motionSettings({...globalMotion, ...z.motion}) : globalMotion);
        const cents = bound + (z.tuneCents ?? 0), max = track ? a.rootMidi + (9.7 + shift - cents / 100) / track : Infinity;
        const end = Math.min(high(z), max);
        if (covered.get(z) < end) {
          ++used; covered.set(z, end);
          speed = Math.max(speed, 2 ** (((end - a.rootMidi) * track - shift + 2.25) / 12 + cents / 1200));
        }
      }
      if (used) {
        const channels = a.channels.length, length = Math.max(4, Math.round(frames * factor)), own = Math.ceil(length * channels * 2 / page);
        audio += own * page; pages += own; ++recordings; regions += used; if (level) ++copies;
        let kept = Math.min(own, startPages(channels, speed));
        if (looped) {
          const start = Math.round(a.loopStart * scale * factor), end = start + Math.max(1, Math.round(loop * factor));
          // A loop from the very start also keeps its end, which the first note reads back into.
          if (!start) kept += Math.max(0, Math.ceil(end * channels * 2 / page) - Math.max(kept, Math.floor((end - Math.min(end, taps)) * channels * 2 / page)));
          if (a.mode === 3 && end < length) reserve = 1024;
        }
        starts += kept;
      }
      if (mine.every(z => covered.get(z) >= high(z))) break;
    }
  });
  const records = 184 + (storedJi(patch.dynamicJi) ? 28 : 0);
  // Groups that do more than silence themselves take two bytes a region in a record of their own.
  const groups = needsGroups(zones) ? 16 + align(regions * 2, 4) : 0;
  // Straight falls take four bytes a region in another.
  const falls = needsFalls(zones) ? 8 + regions * 4 + (groups ? 0 : 8) : 0;
  const metadata = align(128 + recordings * 64 + regions * 48 + pages * 4 + records + (hasMotion ? (regions + 1) * 64 : 0) + groups + falls, page);
  const fit = pages <= memoryPages ? 'memory' : starts + reserve <= streamPages ? 'card' : 'crowded';
  return {bytes: metadata + audio, audio, pages, recordings, copies, starts, reserve, fit, stereo: patch.assets.some(a => a.channels.length === 2)};
}

// Decimal units, as a computer shows a file's size.
const megabytes = bytes => bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
const memory = megabytes(memoryPages * page);

/** What the editor says about a sound's size: a short label, and the reason and remedy for the label's tooltip. */
export function sizeNote(size) {
  const amount = megabytes(size.bytes);
  if (size.fit === 'memory') return {state: size.fit, label: `${amount} · in memory`,
    detail: `The whole sound fits in the HexBoard's ${memory} of sound memory, where the most notes can sound together.`};
  const smaller = `Shorter recordings, fewer velocity layers${size.stereo ? ', mono recordings' : ''} or a narrower key range make it smaller.`;
  if (size.fit === 'card') return {state: size.fit, label: `${amount} · plays from card`,
    detail: `Larger than the HexBoard's ${memory} of sound memory, so it is read from the card while you play, which limits how many notes sound together${size.stereo ? '; stereo more than mono' : ''}. ${smaller}`};
  return {state: size.fit, label: `${amount} · may not load`,
    detail: `The HexBoard keeps the start of every recording in memory, and ${size.recordings} recordings leave too little room to play from the card. Use fewer recordings or velocity layers, or a narrower key range for each.`};
}
