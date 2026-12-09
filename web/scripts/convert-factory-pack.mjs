// Development: moves the default Wavetable sounds from the attack clips their
// author imported to the factory recordings those clips were cut from, with
// Start/Length/Fade/Gain settings that play the same (Sync's own planner, the
// same as "Use whole recordings…"). The clips stay in the pack's assets so
// sounds copied from the earlier defaults still play. Run after
// `npm run generate:attack-samples`; prints each change and how close it is.
import {readFile,writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
const url=new URL('../src/advanced/synth/assets/factory-wavetable-pack.json',import.meta.url);
async function module(path){const r=await build({entryPoints:[new URL(path,import.meta.url).pathname],bundle:true,write:false,platform:'node',format:'esm',logLevel:'silent',define:{'import.meta.env':'{"BASE_URL":"/"}'}});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].text).toString('base64'));}
const {planConversion}=await module('../src/advanced/synth/assets/attackConvert.ts');
const {unpackAsset}=await module('../src/advanced/synth/assets/assets.ts');
const {factorySources}=await module('../src/advanced/synth/assets/attackConvertBrowser.ts');
const {wavetableFromUnknown}=await module('../src/advanced/synth/wavetableSchema.ts');
const pack=JSON.parse(await readFile(url,'utf8'));
const clips=new Map(pack.assets.map(unpackAsset).filter(a=>a.kind==='attack').map(a=>[a.id,a]));
// Read as Sync reads them (older formats open their attack words at the defaults).
const uses=pack.sounds.map((row,i)=>({key:String(i),name:row.sound.name,sound:wavetableFromUnknown(row.sound)})).filter(u=>u.sound.attack?.id&&clips.has(u.sound.attack.id));
const plan=planConversion(uses,clips,factorySources());
if(plan.newAssets.length)throw Error('A factory recording is missing: add it to the generator first.');
for(const c of plan.clips){const o=c.outcome;console.log(`${c.clip.name} (${c.sounds.map(s=>s.name).join(', ')}): ${o.kind==='converted'?`${o.sourceName}, ${o.match.start}+${o.match.frames} frames, fades ${o.match.fadeIn}/${o.match.fadeOut}, ${(20*Math.log10(o.match.gain)).toFixed(2)} dB, within ${Math.round(-o.match.residualDb)} dB`:`kept: ${o.reason}`}`);}
for(const s of plan.sounds)pack.sounds[+s.use.key].sound=s.converted;
await writeFile(url,JSON.stringify(pack)+'\n');
console.log(`${plan.sounds.length} of ${uses.length} default sounds now play factory recordings.`);
