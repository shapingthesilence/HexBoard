// Glide as HexBoard keeps it for a sampler sound: one word with 13 bits of
// milliseconds (or milliseconds an octave), then nearest note, overlapping keys
// only and time an octave; and whether it is switched off, which keeps the word.
// An HBS header holds them in the spare bits of bytes 106, 107, 126 and 127.
export const glideParameter = 27, glideOffParameter = 28;
export const maximumGlideMs = 5000;
export const validGlide = word => Number.isInteger(word) && word >= 0 && word <= 65535 && (word & 8191) <= maximumGlideMs;
export const glideFromWord = (word, off = 0) => ({on: !off && (word & 8191) > 0, ms: (word & 8191) || 100, nearest: !!(word & 8192), always: !(word & 16384), perOctave: !!(word & 32768)});
export const glideToWord = glide => glide.ms + (glide.nearest ? 8192 : 0) + (glide.always ? 0 : 16384) + (glide.perOctave ? 32768 : 0);
export function readGlide(header) {
  const word = header[106] >> 4 | header[107] >> 3 << 4 | header[127] >> 1 << 9;
  if (!validGlide(word)) throw Error('Invalid glide.');
  return {word, off: header[126] >> 7};
}
export function writeGlide(header, word, off = 0) {
  if (!validGlide(word) || (off !== 0 && off !== 1)) throw Error('Invalid glide.');
  header[106] = header[106] & 15 | (word & 15) << 4;
  header[107] = header[107] & 7 | (word >> 4 & 31) << 3;
  header[126] = header[126] & 127 | off << 7;
  header[127] = header[127] & 1 | word >> 9 << 1;
}
