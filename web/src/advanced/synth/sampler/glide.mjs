// Glide in one word, as HexBoard keeps it: 13 bits of milliseconds (or
// milliseconds an octave), then nearest note, overlapping keys only and time
// an octave. Zero never slides. An HBS header holds it in the spare bits of
// bytes 106, 107 and 127.
export const glideParameter = 27;
export const maximumGlideMs = 5000;
export const validGlide = word => Number.isInteger(word) && word >= 0 && word <= 65535 && (word & 8191) <= maximumGlideMs;
export const glideFromWord = word => ({ms: word & 8191, nearest: !!(word & 8192), always: !(word & 16384), perOctave: !!(word & 32768)});
export const glideToWord = glide => glide.ms + (glide.nearest ? 8192 : 0) + (glide.always ? 0 : 16384) + (glide.perOctave ? 32768 : 0);
export function readGlide(header) {
  const word = header[106] >> 4 | header[107] >> 3 << 4 | header[127] >> 1 << 9;
  if (!validGlide(word)) throw Error('Invalid glide.');
  return word;
}
export function writeGlide(header, word) {
  if (!validGlide(word)) throw Error('Invalid glide.');
  header[106] = header[106] & 15 | (word & 15) << 4;
  header[107] = header[107] & 7 | (word >> 4 & 31) << 3;
  header[127] = header[127] & 1 | word >> 9 << 1;
}
