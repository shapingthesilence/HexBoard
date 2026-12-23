// The factory Wavetable sounds: Matthew Parker's collection
// (matthewparkermusic.com), in his order, as a pack. Their attacks are factory
// assets (recordings, or clips the pack carries), so each sound is ready to
// play with its attack audio. Read at start-up
// without the library modules, which in turn start from these sounds. Each
// keeps its arpeggiator and tempo, velocity engine and Dynamic JI: Forbidden
// Echoes' echo is its LFOs following the tempo.
import pack from './factory-wavetable-pack.json';
import {attackSample,unpackAsset} from './assets.ts';
import {libraryFolder} from '../presetFolders.ts';
import {wavetableFromUnknown,type WavetablePreset} from '../wavetableSchema.ts';
import {factoryAttackSamples,attackId} from '../wavetableAttack.ts';
import {storedExtras,type SoundExtras} from '../soundExtras.ts';
const assets=pack.assets.map(unpackAsset);
// Most sounds play a factory recording with Start/Length/Fade settings.
const recordings=factoryAttackSamples.map(sample=>({...sample,id:attackId(sample)}));
type FactorySound=WavetablePreset&SoundExtras;
function withAttack(value:unknown):FactorySound{
 const s:FactorySound={...wavetableFromUnknown(value),...storedExtras(value)},id=s.attack?.id,asset=id?assets.find(a=>a.id===id):undefined;
 if(asset)return {...s,attack:{...attackSample(asset),name:s.attack!.name}};
 const recording=id?recordings.find(r=>r.id===id):undefined;
 return recording?{...s,attack:{...recording,name:s.attack!.name}}:s;
}
export const factoryWavetableSounds:{folder:string;sound:FactorySound}[]=(pack.sounds as {folder:string;sound:unknown}[]).map(r=>({folder:libraryFolder(r.folder),sound:withAttack(r.sound)}));
export const factoryWavetablePresets:WavetablePreset[]=factoryWavetableSounds.map(r=>r.sound);
