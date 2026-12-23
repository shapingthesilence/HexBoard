import {describe,it,expect,vi,beforeEach} from 'vitest';
import {sha256,assetId,pcmBytes} from './identity.mjs';
import {attackAsset,defaultDescriptor,packAsset,unpackAsset,validateAssetRecord,type StoredAsset} from './assets.ts';
import {factoryAssets,isFactoryAsset} from './factory.ts';
import {factoryWavetableSounds} from './factorySounds.ts';
import {AttackEncoding,attackDescriptor,attackId,factoryAttackSamples,type AttackSample} from '../wavetableAttack.ts';
import {P,tableCrc,wavetableFromUnknown,wavetableReferences,type WavetablePreset} from '../wavetableSchema.ts';
import {sampleChecksum} from '../sampleEditing.ts';
import {soundSignature,storedPreset} from '../presetLibrary.ts';
import {S} from '../performanceSchema.ts';
import pack from './factory-wavetable-pack.json';

// The browser's asset library, in memory.
const stored=new Map<string,StoredAsset>();
vi.mock('./store.ts',async()=>{
 const {factoryAsset,findFactoryAsset,factoryAssets}=await import('./factory.ts');
 const getAsset=async(id:string)=>{const f=await factoryAsset(id);return f??stored.get(id);};
 return {
  getAsset,
  assetInfo:async(id:string)=>{const f=factoryAssets.find(a=>a.id===id);return f?{...f,factory:true}:stored.get(id);},
  findAssetInfo:async(kind:string,crc:number,descriptor?:number)=>findFactoryAsset(kind as 'table',crc,descriptor)??[...stored.values()].find(a=>a.kind===kind&&a.crc===crc&&a.descriptor===defaultDescriptor(kind as 'table',descriptor)),
  listAssets:async(kind?:string)=>[...stored.values()].filter(a=>!kind||a.kind===kind),
  findAsset:async(kind:string,crc:number,descriptor?:number)=>{const f=findFactoryAsset(kind as 'table',crc,descriptor);return f?getAsset(f.id):[...stored.values()].find(a=>a.kind===kind&&a.crc===crc&&a.descriptor===defaultDescriptor(kind as 'table',descriptor));},
  putAsset:async(a:StoredAsset)=>{if(isFactoryAsset(a.id))return getAsset(a.id);const old=stored.get(a.id);const next=old??{...a,updated:1};stored.set(a.id,next);return next;},
 };
});
const {soundPack,importSoundFile,readSoundFile,savedSound,playableSound,missingAssets}=await import('./pack.ts');
beforeEach(()=>stored.clear());

const clip=(seed:number,words=800,encoding:AttackEncoding=AttackEncoding.Mono32):AttackSample=>({name:`Clip ${seed}`,encoding,frames:Array.from({length:words},(_,i)=>Math.round(8000*Math.sin(i*(seed+1)/40)))});
/** A factory sound given a custom attack: the patch words follow the clip. */
function withAttack(sound:WavetablePreset,attack:AttackSample):WavetablePreset{
 const parameters=[...sound.parameters],crc=sampleChecksum(attack.frames);
 parameters[P.AttackFrames]=attackDescriptor(attack);parameters[P.AttackCrcLow]=crc&65535;parameters[P.AttackCrcHigh]=crc>>>16;
 return {...sound,parameters,attack:{...attack,id:attackId(attack)}};
}
const json=<T,>(v:T):T=>JSON.parse(JSON.stringify(v));

describe('Asset identity',()=>{
 // Reference digests (Node's crypto); Advanced's asset_identity test uses the same.
 const vectors:[number,string][]=[[0,'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],[55,'576a1bf8d4478657e6dc4af9398544765c2a92cde28478b019235cfed315fc09'],[56,'9b20501dfd1d99161c257950f3444f3e49230c351c5c8e0943ef369f85f5205d'],[64,'d8bc63b4fc1156e5e7d95a418b9bf54cd3174bedbc2db40f74895349b229b3c0'],[65,'1ee23b0fbcaecc1aff4a9e8f1645f35ab2c8e13609cd73b68df8b5e3f63ce073'],[1000,'89f4ff56a25dd1db06a4ce6033603775d705fb96f30f8693733fef602a1ca532'],[20000,'ebddb17d90ee6f7f5e8e60a9569be22b2baeafd8304bd6164aeff12a6a4e2bb4']];
 const hex=(b:Uint8Array)=>Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
 it('is SHA-256 over kind, descriptor and payload, read in any number of pieces',()=>{
  for(const [n,expected] of vectors){const d=Uint8Array.from({length:n},(_,i)=>i*7&255);
   expect(hex(sha256(d))).toBe(expected);expect(hex(sha256(d.subarray(0,n>>1),d.subarray(n>>1)))).toBe(expected);}
  expect(assetId('attack',0x4004,pcmBytes([1,2,3,4]))).toBe('74f0db0f0fba6e97ba2ed0987f22985a');
 });
 it('tells the same audio at another rate or channel layout apart',()=>{
  const mono=clip(1,800,AttackEncoding.Mono32),stereo={...mono,encoding:AttackEncoding.Stereo32};
  expect(attackId(mono)).not.toBe(attackId(stereo));expect(attackId(mono)).toBe(attackId(json(mono)));
 });
 it('refuses an asset whose bytes do not match its identity',()=>{
  const a=attackAsset(clip(2));expect(validateAssetRecord(a)).toBe(a);
  const damaged={...a,data:a.data.slice()};damaged.data[10]^=1;expect(()=>validateAssetRecord(damaged)).toThrow();
  expect(()=>unpackAsset({...packAsset(a),id:'0'.repeat(32)})).toThrow(/identity/);
  expect(unpackAsset(json(packAsset(a)))).toEqual(a);
 });
});

describe('Factory content',()=>{
 it('names every factory sound\'s table and attack by a factory identity',()=>{
  expect(factoryWavetableSounds.length).toBeGreaterThan(0);
  for(const {sound} of factoryWavetableSounds){
   if(tableCrc(sound))expect(isFactoryAsset(sound.table?.id)).toBe(true);
   if(sound.attack){expect(isFactoryAsset(sound.attack.id)).toBe(true);expect(sound.attack.frames?.length).toBe(sound.parameters[P.AttackFrames]&0x3fff);}
  }
  expect(new Set(factoryAssets.map(a=>a.id)).size).toBe(factoryAssets.length);
  for(const s of factoryAttackSamples)expect(isFactoryAsset(attackId(s))).toBe(true);
 });
 // A board saves what it is sent; a sound sent without these is saved with the board's own.
 it('keeps each factory sound\'s arpeggiator and tempo, velocity engine and Dynamic JI',()=>{
  for(const [i,{sound}] of factoryWavetableSounds.entries()){
   const stored=storedPreset(pack.sounds[i].sound);
   expect([sound.performance,sound.velocityEngine,sound.dynamicJi],sound.name).toEqual([stored.performance,stored.velocityEngine,stored.dynamicJi]);
  }
  const named=(name:string)=>factoryWavetableSounds.find(r=>r.sound.name===name)!.sound;
  expect(named('Forbidden Echoes').performance?.values[S.lfoSync]).toBe(1);
  expect(named('Getting Tilted').performance?.values[S.enabled]).toBe(1);
  expect(named('SuperSawce').dynamicJi).toBeDefined();
 });
});

describe('Sounds and packs',()=>{
 const base=factoryWavetableSounds.find(r=>!r.sound.attack&&tableCrc(r.sound))!.sound;
 it('saves a sound with its attack by reference, and plays it with the audio again',async()=>{
  const sound=withAttack(base,clip(3)),saved=await savedSound(sound) as WavetablePreset;
  expect(saved.attack).toEqual({id:attackId(sound.attack as AttackSample),name:'Clip 3'});
  expect(stored.has(saved.attack!.id!)).toBe(true);
  expect(soundSignature(saved)).toBe(soundSignature(sound));
  const played=await playableSound(wavetableFromUnknown(json(saved)));
  expect(played.attack?.frames).toEqual(sound.attack!.frames);
  expect(await missingAssets(saved)).toEqual([]);
 });
 it('exports folders and only the assets a recipient cannot already have',async()=>{
  const factoryOnly=factoryWavetableSounds.find(r=>r.sound.attack)!.sound as WavetablePreset,custom=withAttack(base,clip(4)),again=withAttack({...base,name:'Again'},clip(4));
  const pack=json(await soundPack('Glass',[{folder:'Keys/Glass',favorite:true,sound:custom},{folder:'Keys',sound:again},{folder:'',sound:factoryOnly}]));
  expect(pack.format).toBe('hexboard.pack.v1');
  expect(pack.sounds.map((s:{folder:string})=>s.folder)).toEqual(['Keys/Glass','Keys','']);
  expect(pack.sounds[0].favorite).toBe(true);
  // One copy of the shared custom attack; no factory table or attack audio.
  expect(pack.assets.map((a:{name:string})=>a.name)).toEqual(['Clip 4']);
  expect(JSON.stringify(pack.sounds)).not.toContain('"frames"');
  // Another browser installs the attack once and files each sound in its folder.
  stored.clear();
  const rows=await importSoundFile(pack);
  expect(rows.map(r=>[r.folder,r.sound.name])).toEqual([['Keys/Glass',custom.name],['Keys','Again'],['',factoryOnly.name]]);
  expect([...stored.values()].map(a=>a.name)).toEqual(['Clip 4']);
  for(const r of rows)expect(await missingAssets(r.sound)).toEqual([]);
 });
 it('refuses to export a sound whose asset this browser lacks, and loads it with a notice',async()=>{
  const sound=wavetableReferences(withAttack(base,clip(5)));
  await expect(soundPack('Missing',[{folder:'',sound}])).rejects.toThrow(/Clip 5/);
  expect(await missingAssets(sound)).toEqual(['attack “Clip 5”']);
  expect((await playableSound(sound)).attack).toEqual(sound.attack);
 });
 it('imports older files: embedded attacks and tables join the library',async()=>{
  const sound=withAttack(base,clip(6)),{id:_,...attack}=sound.attack as AttackSample;
  const v15={...json(sound),format:'hexboard.wavetable.v15',attack,table:{id:'factory:old',name:base.table!.name}};
  const file=readSoundFile([v15,v15]);
  expect(file.sounds.map(s=>s.folder)).toEqual(['Imports','Imports']);
  expect(file.assets.map(a=>a.name)).toEqual(['Clip 6']);
  const rows=await importSoundFile(v15);
  expect((rows[0].sound as WavetablePreset).attack).toEqual({id:attackId(attack),name:'Clip 6'});
  // The table was named by an old factory id: it is found by its patch words.
  expect(isFactoryAsset((rows[0].sound as WavetablePreset).table?.id)).toBe(true);
 });
});

describe('Board asset records',async()=>{
 const {encodeRecord,decodeRecord,recordBytes}=await import('./board.ts');
 it('round-trip with the board\'s 96-byte layout and refuse damage',()=>{
  const a=attackAsset(clip(7),'A collection');
  const bytes=encodeRecord(a,true);expect(bytes.length).toBe(recordBytes);
  expect(decodeRecord(bytes)).toEqual({kind:'attack',id:a.id,name:a.name,collection:'A collection',factory:true,crc:a.crc,descriptor:a.descriptor});
  const damaged=bytes.slice();damaged[30]^=1;expect(()=>decodeRecord(damaged)).toThrow();
  // Names keep whole characters and the board's terminating zero.
  const long=decodeRecord(encodeRecord({...a,name:'ü'.repeat(30)}));expect(long.name).toBe('ü'.repeat(19));
 });
});
