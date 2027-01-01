// Plays gesture scripts on Sync's exported simulator and prints what it shows,
// for build_manual.py to compare with this firmware's own. Reads a JSON list of
// tours, each a list of scripts played one after another on a fresh simulator;
// prints one line of JSON per tour: a picture in hex after each script, as the
// native simulator's "picture" command prints it.
// Usage: node sync_pictures.mjs SIMULATOR.mjs MENU_REPORT_BYTES < tours.json
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const { default: createSimulator } = await import(pathToFileURL(resolve(process.argv[2])));
const whereBytes = Number(process.argv[3]);
for (const tour of JSON.parse(readFileSync(0, 'utf8'))) {
  const m = await createSimulator();
  const bytes = (at, n) => Buffer.from(m.HEAPU8.subarray(at, at + n)).toString('hex');
  m._sim_begin();
  m._sim_step(1500);
  console.log(JSON.stringify(tour.map(script => {
    if (script) {
      const n = m.lengthBytesUTF8(script) + 1, at = m._malloc(n);
      m.stringToUTF8(script, at, n);
      m._sim_play(at);
      m._free(at);
      for (let guard = 0; m._sim_busy() && guard < 60000; ++guard) m._sim_step(10);
      m._sim_step(350);
    }
    return bytes(m._sim_where(), whereBytes) + bytes(m._sim_leds(), 140 * 6) + bytes(m._sim_frame(), 128 * 128);
  })));
}
