// Adds factory sounds to a HexBoard Advanced: the tables and attacks they play,
// then the sounds themselves. A sound its folder already has, edited or not, is
// left alone, so a second try carries on where the first one stopped.
import type { MidiTransport } from "../midi/types.ts";
import { withStoppedSynth } from "../advanced/contentMaintenance.ts";
import { PhysicalSynthClient, type DevicePresetFolder } from "../advanced/synth/client.ts";
import { checkDeviceSpace, deviceEngineBase, forgetDeviceLibraries } from "../advanced/synth/DevicePresetLibrary.tsx";
import { factoryWavetableSounds } from "../advanced/synth/assets/factorySounds.ts";
import { savedSound } from "../advanced/synth/assets/pack.ts";
import { getAsset } from "../advanced/synth/assets/store.ts";
import { isWavetablePreset, sameSoundName } from "../advanced/synth/presetLibrary.ts";
import type { FactorySoundName } from "./sets.ts";

export interface InstallProgress { label: string; done: number; total: number }
type Rows = typeof factoryWavetableSounds;

const lunaWave = deviceEngineBase(7);
/** SD card when there is one, as Sync's Library saves. */
const preferredMedium = 0;

/** The wanted sounds the board does not have. The synth must be stopped. */
export async function missingSounds(client: PhysicalSynthClient, wanted: Rows): Promise<Rows> {
  const namesIn = async (index: number) => {
    let names: string[] = [];
    await client.browsePresetFolder(lunaWave + index * 32, preferredMedium, () => {}, rows => { names = rows.map(row => row.label.name); });
    return names;
  };
  // Reading any folder also selects the engine whose folders are listed next.
  await namesIn(0).catch(() => undefined);
  const folders: DevicePresetFolder[] = (await client.presetFolders()).filter(folder => folder.mask);
  const held = new Map<string, string[]>();
  for (const name of new Set(wanted.map(row => row.folder))) {
    const folder = folders.find(candidate => candidate.name === name);
    held.set(name, folder ? await namesIn(folder.index) : []);
  }
  const missing = wanted.filter(row => !held.get(row.folder)!.some(name => sameSoundName(name, row.sound.name)));
  checkDeviceSpace(folders.flatMap(folder => Array.from({ length: 32 }, (_, bit) => folder.mask >>> bit & 1)
    .filter(Boolean).map(() => ({ folder: folder.name }))), missing);
  return missing;
}

/** Returns how many sounds were added. */
export async function installFactorySounds(transport: MidiTransport, names: FactorySoundName[], progress: (value: InstallProgress) => void): Promise<number> {
  const wanted = factoryWavetableSounds.filter(row => names.some(([folder, name]) => row.folder === folder && row.sound.name === name));
  const client = new PhysicalSynthClient(transport, undefined, true);
  // The board's own screen says why it is not playing.
  const step = (label: string, done: number, total: number) => { progress({ label, done, total }); client.boardProgress({ label, completed: done, total }); };
  return withStoppedSynth(client, async () => {
    try {
      step("Looking at your sounds", 0, 1);
      const missing = await missingSounds(client, wanted);
      const ids = new Set<string>();
      for (const row of missing) {
        const sound = await savedSound(row.sound);
        if (!isWavetablePreset(sound)) continue;
        for (const id of [sound.table?.id, sound.attack?.id]) if (id) ids.add(id);
      }
      const total = ids.size + missing.length;
      let done = 0;
      if (ids.size) await client.holdingLiveSound(async () => {
        for (const id of ids) {
          step("Adding what the sounds play", done++, total);
          const asset = await getAsset(id);
          if (!asset) throw Error("Sync could not load part of a sound. Check your internet connection, then try again.");
          await client.installBoardAsset(asset, "flash", true);
        }
      });
      for (const row of missing) {
        step(`Adding ${row.sound.name}`, done++, total);
        await client.saveDevicePreset(row.sound, lunaWave, { name: row.sound.name, folder: row.folder, favorite: false }, preferredMedium, undefined, true);
      }
      return missing.length;
    } finally {
      client.boardProgress();
      forgetDeviceLibraries();
    }
  });
}
