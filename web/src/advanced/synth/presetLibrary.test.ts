import {describe,it,expect} from 'vitest';
import {initialPreset,defaultSampleLoop} from './schema.ts';
import {factoryWavetablePresets,P} from './wavetableSchema.ts';
import {storedPreset,isPhysicalPreset,libraryEntry,libraryFolder,presetEngine,browserSaveTarget,filterEntries,favoritesFilter,importedPresets,type LibraryPreset} from './presetLibrary.ts';
describe('Advanced sound library',()=>{
 it('embeds active excitation PCM and loop settings without changing the source',()=>{const p=structuredClone(initialPreset);p.parameters[21]=0;p.sample={...p.sample,enabled:true,name:'Rain',frames:Array(400).fill(123),loop:{mode:1,start:40,end:360,crossfade:40}};const result=storedPreset(p);expect(result).toEqual(p);expect(result).not.toBe(p);});
 it('discards inactive and bow-bypassed PCM on storage or a full sound switch',()=>{for(const bow of [false,true]){const p=structuredClone(initialPreset);p.parameters[21]=bow?65535:0;p.sample={...p.sample,enabled:bow,name:'Unused',frames:Array(400).fill(123),loop:{mode:1,start:0,end:400,crossfade:20}};const result=storedPreset(p);if(!isPhysicalPreset(result))throw Error('Wrong type');expect(result.sample.enabled).toBe(false);expect(result.sample.frames).toEqual([]);expect(result.sample.name).toBe('');expect(result.sample.loop).toEqual(defaultSampleLoop());expect(p.sample.frames).toHaveLength(400);}});
 it('keeps a sample saved in a different preset independent of replacement',()=>{const p=structuredClone(initialPreset);p.sample={...p.sample,enabled:true,frames:[0,123,-123,0]};const saved=storedPreset(p);storedPreset(initialPreset);if(!isPhysicalPreset(saved))throw Error('Wrong type');expect(saved.sample.frames).toEqual([0,123,-123,0]);});
 it('keeps names and folders separate from stable identity',()=>{const entry=libraryEntry({id:'stable-id',preset:initialPreset,folder:' / Pianos // Glass / ',favorite:true,updated:4});expect(entry.id).toBe('stable-id');expect(entry.folder).toBe('Pianos/Glass');expect(entry.favorite).toBe(true);expect(presetEngine(entry.preset)).toBe(2);expect(libraryFolder('  / / ')).toBe('');expect(()=>libraryEntry({...entry,id:''})).toThrow();});
 it('updates the linked sound in place and names any sound a save would overwrite',()=>{const row=(id:string,name:string,folder:string,engine:2|7=2):LibraryPreset=>({id,folder,favorite:id==='a',updated:1,preset:{...(engine===7?factoryWavetablePresets[0]:initialPreset),name}});const rows=[row('a','Brass','Leads'),row('b','Pad','Pads'),row('c','Pad','Pads',7)];
  expect(browserSaveTarget(rows,2,'a','Brass','Leads')).toEqual({id:'a',favorite:true,remove:undefined,conflict:undefined});
  expect(browserSaveTarget(rows,2,'a',' brass ','Pads')).toMatchObject({id:'a',remove:undefined});
  // A new name is a new sound: the linked one is left alone, and nothing is asked unless the name is taken.
  expect(browserSaveTarget(rows,2,'a','Brass 2','Leads')).toEqual({id:undefined,favorite:false,conflict:undefined});
  expect(browserSaveTarget(rows,2,'a','Pad','Pads')).toMatchObject({id:'b',conflict:rows[1]});
  expect(browserSaveTarget(rows,2,undefined,'Pad','Pads')).toMatchObject({id:'b',conflict:rows[1]});
  expect(browserSaveTarget(rows,2,'c','New','Pads')).toEqual({id:undefined,favorite:false,conflict:undefined});
  expect(filterEntries(rows,favoritesFilter,'').map(r=>r.id)).toEqual(['a']);expect(filterEntries(rows,'Pads','pad').map(r=>r.id)).toEqual(['b','c']);});
 it('keeps wavetable patches and their table references in the shared library',()=>{const wave=structuredClone(factoryWavetablePresets[0]);wave.parameters[P.TableLow]=1234;wave.table={id:'shared-table',name:'Shared Table'};const entry=libraryEntry({id:'wave',preset:wave,folder:'Pads',favorite:true,updated:4});expect(presetEngine(entry.preset)).toBe(7);expect(entry.preset).toEqual(wave);});
 it('imports single sounds and exported selections',()=>{expect(importedPresets(initialPreset)).toHaveLength(1);expect(importedPresets([factoryWavetablePresets[0],initialPreset])).toHaveLength(2);});
 it('refuses retired Juno and DX7 sounds',()=>{expect(()=>storedPreset({format:'hexboard.advanced.v2',engine:4,name:'Old pad'})).toThrow(/no longer supported/);});
});

it('fingerprints what a save would store, so an edit shows and undoing it clears', async () => {
 const {soundSignature, uniqueSoundName} = await import('./presetLibrary.ts');
 const sound = factoryWavetablePresets[0], same = JSON.parse(JSON.stringify(sound));
 expect(soundSignature(sound)).toBe(soundSignature(same));
 const edited = {...sound, parameters: sound.parameters.map((v, i) => i === P.Cutoff ? (v + 1) % 65536 : v)};
 expect(soundSignature(edited)).not.toBe(soundSignature(sound));
 expect(soundSignature({...sound, name: `${sound.name} 2`})).not.toBe(soundSignature(sound));
 // Something that is not a sound has no fingerprint, and never throws.
 expect(soundSignature({format: 'nope'})).toBeUndefined();
 // "Save as new" keeps both by taking the next free number.
 expect(uniqueSoundName(['Pad'], 'Lead')).toBe('Lead');
 expect(uniqueSoundName(['Pad'], 'Pad')).toBe('Pad 2');
 expect(uniqueSoundName(['Pad', 'Pad 2', 'Pad 3'], 'Pad 2')).toBe('Pad 4');
 expect(uniqueSoundName(['x'.repeat(60)], 'x'.repeat(60))).toHaveLength(60);
});
