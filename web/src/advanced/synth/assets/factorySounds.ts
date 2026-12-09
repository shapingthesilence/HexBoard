// The factory Wavetable sounds: Matthew Parker's collection
// (matthewparkermusic.com), in his order, as a pack. Their attacks are factory
// assets, so each sound is ready to play with its attack audio. Read at start-up
// without the library modules, which in turn start from these sounds.
import pack from './factory-wavetable-pack.json';
import {attackSample,unpackAsset} from './assets.ts';
import {libraryFolder} from '../presetFolders.ts';
import {wavetableFromUnknown,type WavetablePreset} from '../wavetableSchema.ts';
const assets=pack.assets.map(unpackAsset);
function withAttack(value:unknown):WavetablePreset{
 const s=wavetableFromUnknown(value),asset=s.attack&&assets.find(a=>a.id===s.attack!.id);
 return asset?{...s,attack:{...attackSample(asset),name:s.attack!.name}}:s;
}
export const factoryWavetableSounds:{folder:string;sound:WavetablePreset}[]=(pack.sounds as {folder:string;sound:unknown}[]).map(r=>({folder:libraryFolder(r.folder),sound:withAttack(r.sound)}));
export const factoryWavetablePresets:WavetablePreset[]=factoryWavetableSounds.map(r=>r.sound);
