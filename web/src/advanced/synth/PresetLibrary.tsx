import {defaultPerformance,publishPerformance,publishPerformanceState,publishPerformanceVelocity,usePerformance,usePerformanceVelocity} from './performanceSchema.ts';
import {publishJi,publishJiSound,useJi} from './dynamicJi.ts';
import {defaultJi} from './jiSettings.mjs';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useAutosave} from '../../editor/useAutosave.ts';
import {writeStoredText} from '../../editor/autosave.ts';
import {EditorBar,EditorBarField,LeaveSoundDialog,OverBudgetDialog,OverwriteDialog,UnsavedMark} from '../../components/EditorBar.tsx';
import {FolderField} from '../../components/FolderField.tsx';
import {LibraryChip,LibraryChips,LibraryColumn,LibraryDialog,LibraryEmpty,LibraryList,LibraryRow,LibrarySearch} from '../../components/Library.tsx';
import {budgetPercent,soundCost} from './overBudget.ts';
import {updateBoardSounds} from './assets/boardSoundUpdate.ts';
import {SoundStepper} from './SoundStepper.tsx';
import {soundListName,stepIndex,stepLists,type SoundList,type StepWay} from './soundStepper.ts';
import {DevicePresetLibrary,checkDeviceSpace,useDeviceLibrary,deviceEngineBase,deviceOrder,type DeviceMedium,type DeviceRow} from './DevicePresetLibrary.tsx';
import {deviceFavoriteLimit,type PhysicalSynthClient,type DeviceFavorite} from './client.ts';
import {factoryPhysicalPresets,initPatchName} from './schema.ts';
import {playableSound,missingAssets,savedSound} from './assets/pack.ts';
import {AssetLibraryColumn} from './AssetLibraryColumn.tsx';
import {factoryWavetableSounds} from './assets/factorySounds.ts';
import {factoryAssets,currentFactoryAssets} from './assets/factory.ts';
import {assetInfo,getAsset,listAssets} from './assets/store.ts';
import {tableCrc} from './wavetableSchema.ts';
import {LibraryBulkActions} from '../../components/LibraryBulkActions.tsx';
import {SynthProgress} from './SynthProgress.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import type {PackSound} from './assets/pack.ts';
import {OrganizeLibraryItemDialog} from '../../components/OrganizeLibraryItemDialog.tsx';
import {bakedSound,storedPreset,presetEngine,libraryFolder,readLibrary,putLibraryPreset,removeLibraryPreset,downloadPack,importedSounds,isWavetablePreset,isPhysicalPreset,folderName,presetName,favoritesFilter,filterEntries,folderCounts,sameName,sameSoundName,browserSaveTarget,soundSignature,uniqueSoundName,type SoundPreset,type LibraryPreset} from './presetLibrary.ts';

/** `list` is where the sound was loaded from, so Previous and Next stay there after it is saved elsewhere too. */
interface Link {browser?:string;device?:{slot:number;folder:string;medium:1|2};factory?:string;list?:SoundList}
/** A run of steps: clicks made while a sound loads move `at`, and only the last one is opened in the editor. */
interface Stepping {waiting:StepWay[];rows?:{key:string;load:()=>Promise<void|false>}[];at:number}
/** `saved` is the fingerprint of the sound as it was last saved or loaded. */
interface Identity {link:Link;folder:string;saved?:string}
interface OverwriteQuestion {stored:string;where:string;name:string;allowNew:boolean;answer:(choice?:'overwrite'|'new')=>void}
const identityKey=(engine:number)=>`hexboard.advanced.library.${engine}`;
function readIdentity(engine:number):Identity{try{const v=JSON.parse(localStorage.getItem(identityKey(engine))??'null');if(v&&typeof v.folder==='string'&&typeof v.link==='object')return {link:v.link,folder:v.folder,saved:typeof v.saved==='string'?v.saved:undefined};}catch{/* Private windows may refuse storage. */}return {link:{},folder:''};}
function writeIdentity(engine:number,value:Identity){try{writeStoredText(localStorage,identityKey(engine),JSON.stringify(value));}catch{/* The current page still holds the identity. */}}
const engineName=(engine:number)=>engine===7?'LunaWave':'SkyBow';
const folderOf=(slot:number)=>Math.floor(slot/32)%32;
const factoryRows=(engine:number):LibraryPreset[]=>(engine===7?factoryWavetableSounds:factoryPhysicalPresets.map(sound=>({sound,folder:'Factory'})))
 .map(({sound,folder},i)=>({id:`factory-${i}`,preset:sound,folder,favorite:false,updated:0}));
const factoryKey=(row:LibraryPreset)=>`${row.folder}/${row.preset.name}`;
const browserFavoriteLimit=32; // Shared across engines, like HexBoard favorites.

function FolderChips({label,rows,folder,favorites,onFolder}:{label:string;rows:LibraryPreset[];folder:string|null;favorites?:boolean;onFolder:(f:string|null)=>void}){
 const starred=rows.filter(r=>r.favorite).length;
 return <LibraryChips label={`${label} folders`}>
  <LibraryChip label="All" count={rows.length} active={folder===null} onClick={()=>onFolder(null)}/>
  {favorites&&starred>0&&<LibraryChip label="★ Favorites" count={starred} active={folder===favoritesFilter} onClick={()=>onFolder(favoritesFilter)}/>}
  {folderCounts(rows).map(([f,n])=><LibraryChip key={f} label={folderName(f)} count={n} active={folder===f} onClick={()=>onFolder(f)}/>)}
 </LibraryChips>;
}

/** `onUnsaved` reports whether the sound has changed since it was last saved or loaded, or never was.
 * `onLoad` gets `silent` for a sound past the DSP budget: it opens in the editor, and the board does not play it.
 * `onSaved` runs after the editor's sound is saved: a save leaves out what is bypassed, and the editor drops it too. */
export function PresetLibrary({preset,client,disabled,onLoad,onDeviceLoad,onBusy,onRename,onImportAsset,onUnsaved,onSaved}:{onUnsaved?:(unsaved:boolean)=>void;onSaved?:()=>void;preset:SoundPreset;client?:PhysicalSynthClient;disabled?:boolean;onLoad:(p:SoundPreset,silent:boolean)=>Promise<void>;onDeviceLoad:(engine:number,name:string)=>Promise<void>;onBusy?:(v:boolean)=>void|Promise<void>;onRename:(name:string)=>void;onImportAsset?:(value:unknown)=>Promise<boolean>}){
 const engine=presetEngine(preset),label=engineName(engine),performance=usePerformance(),velocityEngine=usePerformanceVelocity(),dynamicJi=useJi().sound;
 const [picker,setPicker]=useState<'factory'|'assets'>();
 const [open,setOpen]=useState(false),[entries,setEntries]=useState<LibraryPreset[]>([]),[identity,setIdentity]=useState(()=>readIdentity(engine)),[medium,setMedium]=useState<DeviceMedium>(0),[working,setWorking]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [browserFolder,setBrowserFolder]=useState<string|null>(null),[browserQuery,setBrowserQuery]=useState(''),[factoryQuery,setFactoryQuery]=useState(''),[selected,setSelected]=useState<string[]>([]),[organizing,setOrganizing]=useState<LibraryPreset>(),[organizingDevice,setOrganizingDevice]=useState<DeviceRow>();
 const library=useDeviceLibrary(client,engine,medium,open);
 // Long work (exports, copies, restoring factory content) shows a bar here.
 const [progress,setProgress]=useState<Progress>();
 const step=(label:string,completed:number,total:number)=>{setProgress({label,completed,total});client?.boardProgress({label,completed,total});};
 const pendingDevice=useRef<{engine:number;name:string}|undefined>(undefined);
 // The sound in the editor against the one last saved or loaded. A load reaches
 // the editor a render later, so it asks for the next fingerprint to be kept.
 const [signature,setSignature]=useState<string>(),[adoptions,setAdoptions]=useState(0),adopt=useRef(false);
 const [question,setQuestion]=useState<OverwriteQuestion>();
 const [heavy,setHeavy]=useState<{name:string;percent:number;answer:(open:boolean)=>void}>();
 const askHeavy=(name:string,percent:number)=>new Promise<boolean>(answer=>setHeavy({name,percent,answer:open=>{setHeavy(undefined);answer(open);}}));
 const adoptLoaded=()=>{adopt.current=true;setAdoptions(v=>v+1);};
 const askOverwrite=(stored:string,where:string,name:string,allowNew=true)=>new Promise<'overwrite'|'new'|undefined>(answer=>setQuestion({stored,where,name,allowNew,answer}));
 const answer=(choice?:'overwrite'|'new')=>{question?.answer(choice);setQuestion(undefined);};
 const launcher=useRef<HTMLButtonElement>(null),files=useRef<HTMLInputElement>(null);
 const {link,folder}=identity;
 const updateIdentity=(next:Partial<Identity>)=>setIdentity(v=>({...v,...next}));
 useAutosave(()=>writeIdentity(engine,identity),[engine,identity]);
 const fingerprint=()=>soundSignature({...preset,performance,velocityEngine,dynamicJi,name:presetName(preset.name)});
 useEffect(()=>{
  // Fingerprinting reads the whole sound (and any sample): wait for a pause in editing.
  const timer=setTimeout(()=>{const next=fingerprint();setSignature(next);if(adopt.current&&next){adopt.current=false;setIdentity(v=>({...v,saved:next}));}},adopt.current?0:180);
  return()=>clearTimeout(timer);
 },[preset,performance,velocityEngine,dynamicJi,adoptions]);
 const unsaved=identity.saved!==undefined&&signature!==undefined&&signature!==identity.saved;
 const reportUnsaved=useRef(onUnsaved);reportUnsaved.current=onUnsaved;
 // A sound that was never saved or loaded is unsaved work too.
 const neverSaved=identity.saved===undefined;
 useEffect(()=>{reportUnsaved.current?.(unsaved||neverSaved);},[unsaved,neverSaved]);
 // A save pulses where it went (and its message) a few times, so it is noticed.
 const [pulse,setPulse]=useState<{where:'browser'|'device';count:number}>();
 const saved=(where:'browser'|'device')=>setPulse(v=>({where,count:(v?.count??0)+1}));
 useEffect(()=>{void readLibrary().then(setEntries).catch(e=>setError(String(e)));},[]);
 useEffect(()=>{if(open)void readLibrary().then(setEntries).catch(e=>setError(String(e)));},[open]);
 const operation=async(fn:()=>Promise<void>)=>{setWorking(true);setError('');setNotice('');setPulse(undefined);try{await onBusy?.(true);await fn();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{onBusy?.(false);setWorking(false);setProgress(undefined);client?.boardProgress(undefined);}};
 const run=(fn:()=>Promise<void>)=>void operation(fn);
 const mine=entries.filter(e=>presetEngine(e.preset)===engine),linked=mine.find(e=>e.id===link.browser);
 const factory=picker==='factory'?factoryRows(engine):[];
 // Every folder a save could join, in this browser or on the HexBoard.
 const folders=[...new Set([...folderCounts(mine).map(([f])=>f),...(library.catalog?.folders??[]).filter(f=>f.mask).map(f=>f.name)])].filter(Boolean).sort((a,b)=>a.localeCompare(b));
 const current=()=>bakedSound(storedPreset({...preset,performance,velocityEngine,dynamicJi,name:presetName(preset.name)}));
 // A device audition is only read back (with any PCM) when it is needed.
 const sound=async()=>pendingDevice.current&&client?storedPreset(await client.readSound(pendingDevice.current.name)):current();
 const refreshEntries=async()=>setEntries(await readLibrary());

 // A save that would replace a stored sound asks first: overwrite it, keep both, or cancel.
 const saveBrowser=async(p:SoundPreset,path:string,linkedId?:string)=>{
  const rows=await readLibrary();let t:{id?:string;favorite:boolean;remove?:string;conflict?:LibraryPreset}=browserSaveTarget(rows,engine,linkedId,p.name,path),sound=p;
  const replaced=t.conflict??(t.id?rows.find(r=>r.id===t.id):undefined);
  if(replaced){
   const choice=await askOverwrite(replaced.preset.name,`Browser Library · ${folderName(replaced.folder)}`,p.name);
   if(!choice)return undefined;
   if(choice==='new'){
    const taken=rows.filter(r=>presetEngine(r.preset)===engine&&r.folder===path).map(r=>r.preset.name);
    sound={...p,name:uniqueSoundName(taken,p.name)} as SoundPreset;t={favorite:false};
   }
  }
  const entry:LibraryPreset={id:t.id??crypto.randomUUID(),preset:sound,folder:path,favorite:t.favorite,updated:Date.now()};
  await putLibraryPreset(entry);if(t.remove)await removeLibraryPreset(t.remove);await refreshEntries();return entry;
 };
 const saveCurrentToBrowser=(asNew:boolean)=>run(async()=>{
  let p=current();
  if(client)p={...p,velocityEngine:(await client.status()).preset.velocityEngine};
  const path=libraryFolder(folder),entry=await saveBrowser(p,path,asNew?undefined:link.browser);if(!entry)return;
  if(entry.preset.name!==p.name)onRename(entry.preset.name);
  updateIdentity({folder:path,link:{...link,browser:entry.id},saved:soundSignature(entry.preset)});
  setNotice(`Saved “${entry.preset.name}” in this browser${isPhysicalPreset(p)&&p.sample.enabled?', including its sample':''}.`);saved('browser');onSaved?.();
 });
 const saveCurrentToHexBoard=()=>run(async()=>{
  if(!client)return;let p=current();
  p={...p,velocityEngine:(await client.status()).preset.velocityEngine};const path=libraryFolder(folder),base=deviceEngineBase(engine);
  // Fetch the destination folder even when the preset library has not been opened.
  const state=await client.presetCatalog(0,base,medium);
  const storage=state.medium===2?2:1;
  const target=(await client.presetFolders()).find(f=>f.mask&&libraryFolder(f.name)===path);
  let rows:Pick<DeviceRow,'id'|'label'>[]=[];
  if(target)await client.browsePresetFolder(base+32*target.index,storage,()=>{},r=>{rows=r;});
  const clash=rows.find(row=>sameSoundName(row.label.name,p.name));
  let replace=clash;
  if(replace){
   const stored=replace.label.name;
   const choice=await askOverwrite(stored,`HexBoard Library · ${folderName(path)}`,p.name);
   if(!choice)return;
   if(choice==='new'){
    const taken=rows.filter(row=>row.label.folder===path).map(row=>row.label.name);
    p={...p,name:uniqueSoundName([...taken,stored],p.name)} as SoundPreset;replace=undefined;onRename(p.name);
   }
  }
  await installSoundAssets([p]);
  const kept=replace,favorite=!!kept?.label.favorite;
  const r=await client.saveDevicePreset(p,kept?.id??base,{name:p.name,folder:path,favorite},storage,undefined,!kept);
  updateIdentity({folder:path,link:{...link,device:{slot:r.slot,folder:path,medium:r.medium===2?2:1}},saved:soundSignature(p)});await refreshSaved(r.slot,r.error);if(r.error!==7)setNotice(`Saved “${p.name}” to the HexBoard ${r.medium===2?'SD card':'internal flash'}.`);saved('device');onSaved?.();
 });
 const refreshSaved=async(slot:number,warning?:number)=>{
  if(warning!==7)return library.refresh([folderOf(slot)]);
  // Publication succeeded. A failed index refresh must never suggest saving a second copy.
  try{await library.refresh([folderOf(slot)]);setNotice('Sound saved. Check Favorites after refreshing the library.');}
  catch{setNotice('Sound saved. Refresh the library to retry the Favorites update.');}
 };
 /** False when the player chose not to open a sound past the DSP budget. The sound they were already editing (`held`) opens without asking. */
 const loadLocal=async(stored:SoundPreset,held=false)=>{
  const p=await playableSound(stored),missing=await missingAssets(p),cost=soundCost(p),silent=!!client&&!cost.fits;
  if(silent&&!held&&!await askHeavy(p.name,budgetPercent(cost.us)))return false;
  await onLoad(p,silent);if(missing.length)setError(`${p.name} needs the ${missing.join(' and ')}, which this browser does not have. Import the pack that carries ${missing.length>1?'them':'it'}.`);if(client)await client.recallPerformance(p);else{publishPerformance(p.performance??defaultPerformance());publishPerformanceVelocity(p.velocityEngine??0);publishJiSound(p.dynamicJi??defaultJi());}
  return true;
 };
 const loadBrowser=async(row:LibraryPreset,quiet=false)=>{if(!await loadLocal(storedPreset(row.preset)))return false;pendingDevice.current=undefined;setNotice(quiet?'':`Loaded ${row.preset.name}.`);updateIdentity({folder:row.folder,link:{browser:row.id,list:'browser'}});adoptLoaded();};
 const loadFactory=async(row:LibraryPreset,quiet=false)=>{if(!await loadLocal(storedPreset(row.preset)))return false;pendingDevice.current=undefined;setNotice(quiet?'':`Loaded ${row.preset.name}. Save it to keep your changes.`);updateIdentity({folder:'',link:{factory:factoryKey(row),list:'factory'}});adoptLoaded();};
 // A sound whose table or attack is not on the board plays without it there; installing it (Copy to HexBoard, or Restore factory content) brings it back.
 const missingOnBoard=async(name:string,missing=0)=>{
  if(!missing||!client)return '';
  // The names the sound was saved with say which asset it is.
  const names=await client.boardAssetNames().catch(()=>undefined),quote=(n?:string)=>n?` “${n}”`:'';
  const what=[missing&1?`table${quote(names?.table)}`:'',missing&2?`attack recording${quote(names?.attack)}`:''].filter(Boolean).join(' and ');
  return ` ${name} plays without its ${what}: the HexBoard does not have ${missing===3?'them':'it'}. Copy the sound to the HexBoard from a browser that has ${missing===3?'them':'it'}, or restore factory content.`;
 };
 const loadDevice=async(r:DeviceRow,quiet=false)=>{const s=await client!.presetCatalog(2,r.id,r.medium);pendingDevice.current={engine:r.label.engine,name:r.label.name};updateIdentity({folder:r.label.folder,link:{device:{slot:r.id,folder:r.label.folder,medium:r.medium},list:'device'}});const missing=await missingOnBoard(r.label.name,s.missing);setNotice(quiet?missing.trim():`Loaded ${r.label.name} in ${(s.elapsedMs/1000).toFixed(2)} s.${missing}`);};
 const loadFavorite=async(f:DeviceFavorite)=>{
  const s=await client!.presetCatalog(2,f.slot,f.medium);pendingDevice.current={engine:f.engine,name:f.name};
  const row=library.catalog?.rows.find(r=>r.id===f.slot&&r.medium===f.medium);updateIdentity({folder:row?.label.folder??'',link:{device:{slot:f.slot,folder:row?.label.folder??'',medium:f.medium},list:'device'}});
  setNotice(`Loaded ${f.name} in ${(s.elapsedMs/1000).toFixed(2)} s.`);
 };
 /** The HexBoard's folders as they are now: read them first if the library has not been opened. */
 const boardFolders=async()=>{if(!library.catalog)await library.refresh();return library.catalog;};
 /** Checks that every sound fits its folder before anything is written: at
  * most 32 sounds in a folder and 32 folders for the engine. */
 const checkSpace=(catalog:NonNullable<typeof library.catalog>,adding:{folder:string}[])=>checkDeviceSpace(catalog.rows.map(r=>r.label),adding);
 /** Puts each Wavetable sound's table and attack in the board's asset library, so the board can offer them. */
 const installSoundAssets=async(sounds:SoundPreset[])=>{
  const ids=new Set<string>();
  for(const p of sounds){const s=await savedSound(p);if(!isWavetablePreset(s))continue;if(tableCrc(s)&&s.table?.id)ids.add(s.table.id);if(s.attack?.id)ids.add(s.attack.id);}
  if(!ids.size)return;
  // Assets the board already stores only need listing; the rest are sent. The
  // board's asset library answers only with the synth stopped, so the live
  // sound is held throughout and plays again afterwards.
  await client!.holdingLiveSound(async()=>{
   const send:Awaited<ReturnType<typeof getAsset>>[]=[];
   for(const id of ids){const asset=await getAsset(id);if(asset&&!await client!.registerStoredAsset(asset,!!asset.factory))send.push(asset);}
   for(const [n,asset] of send.entries()){if(!asset)continue;setNotice(`Sending assets to the HexBoard (${n+1} of ${send.length})…`);await client!.installBoardAsset(asset,'flash',!!asset.factory);}
  });
 };
 // Saving never changes the playing sound: the HexBoard stores it without loading it.
 const copyToHexBoard=async(rows:LibraryPreset[])=>{
  if(!client||!rows.length)return;const touched=new Set<number>();let copied=0;
  const catalog=await boardFolders();if(catalog)checkSpace(catalog,rows);
  await installSoundAssets(rows.map(r=>r.preset));
  try{for(const r of rows){step(`Copying “${r.preset.name}” to the HexBoard`,copied,rows.length);const s=await client.saveDevicePreset(r.preset,deviceEngineBase(engine),{name:r.preset.name,folder:r.folder,favorite:false},medium,undefined,true);touched.add(folderOf(s.slot));copied++;}}
  finally{if(touched.size)await library.refresh([...touched]);}
  setSelected([]);setNotice(`Copied ${copied===1?`“${rows[0].preset.name}”`:`${copied} presets`} to the HexBoard.`);
 };
 /** Installs every missing factory table and attack (to internal flash when it
  * fits) and adds each factory sound its folder lacks. A sound already there
  * under the same name, edited or not, is kept. */
 const restoreFactory=async()=>{
  if(!client)return;
  await client.holdingLiveSound(async()=>{let n=0;const rows=currentFactoryAssets();for(const row of rows){const asset=await getAsset(row.id);if(!asset)continue;step('Installing factory tables and attacks',n++,rows.length);await client.installBoardAsset(asset,'flash',true);}});
  await library.refresh();const catalog=library.catalog;if(!catalog)return;
  const missing=factoryWavetableSounds.filter(r=>!catalog.rows.some(x=>x.label.folder===r.folder&&sameSoundName(x.label.name,r.sound.name)));
  checkSpace(catalog,missing);const touched=new Set<number>();
  try{for(const [i,r] of missing.entries()){step('Adding factory sounds',i,missing.length);const s=await client.saveDevicePreset(r.sound,deviceEngineBase(engine),{name:r.sound.name,folder:r.folder,favorite:false},medium,undefined,true);touched.add(folderOf(s.slot));}}
  finally{if(touched.size)await library.refresh([...touched]);}
  // The board now has every factory sound, so Sync need not offer the newest ones.
  await client.factorySoundsGiven().catch(()=>undefined);
  setNotice(missing.length?`Restored ${missing.length} factory sound${missing.length===1?'':'s'} and the factory assets.`:'Every factory sound and asset is on the HexBoard.');
 };
 /** Lists tables and attacks the board stored before its asset library, when
  * Sync knows them (factory or this browser), so the board can offer them. */
 const registerStored=async(where:'sd'|'flash')=>{
  if(!client)return 0;
  const listed=new Set((await client.boardAssets(where)).map(a=>`${a.kind}:${a.crc}:${a.kind==='attack'?a.descriptor&0x3fff:0}`));
  const known=[...factoryAssets.map(a=>({...a,factory:true})),...(await listAssets()).map(a=>({...a,factory:false}))];
  let added=0;
  for(const kind of ['table','attack'] as const)for(const f of await client.boardAssetFiles(where,kind)){
   if(listed.has(`${kind}:${f.crc}:${f.words}`))continue;
   const match=known.find(a=>a.kind===kind&&a.crc===f.crc&&(kind==='table'||(a.descriptor&0x3fff)===f.words));if(!match)continue;
   const info=await assetInfo(match.id);if(!info)continue;
   try{await client.registerBoardAsset(where,info,match.factory);added++;}catch{/* A file that does not match its name stays unlisted. */}
  }
  return added;
 };
 const copyToBrowser=async(r:DeviceRow)=>{await loadDevice(r);const p=storedPreset(await client!.readSound(r.label.name)),entry=await saveBrowser(p,libraryFolder(r.label.folder));if(!entry)return;updateIdentity({folder:entry.folder,link:{browser:entry.id,device:{slot:r.id,folder:r.label.folder,medium:r.medium},list:'device'}});setNotice(`Copied ${r.label.name} to this browser.`);};
 /** Reads HexBoard sounds by recalling each in turn, then puts back the sound
  * the editor holds, so the board plays it again. */
 const readDeviceSounds=async(rows:DeviceRow[],verb:string)=>{
  const held=current(),out:PackSound[]=[];
  try{for(const r of rows){step(`${verb} “${r.label.name}”`,out.length,rows.length);await client!.presetCatalog(2,r.id,r.medium);out.push({folder:libraryFolder(r.label.folder),...(r.label.favorite?{favorite:true}:{}),sound:storedPreset(await client!.readSound(r.label.name))});}}
  finally{step('Restoring the sound you were editing',rows.length,rows.length);pendingDevice.current=undefined;await loadLocal(held,true).catch(()=>{});}
  return out;
 };
 /** Development only: every stored sound into the board's current file format (assets/boardSoundUpdate.ts). */
 const updateAll=async()=>{
  const done=await updateBoardSounds(client!,step);await library.refresh();
  if(done.failed.length)throw Error(`${done.failed.map(n=>`“${n}”`).join(', ')} could not be updated and ${done.failed.length===1?'is':'are'} stored as before.${done.updated?` ${done.updated} others are up to date.`:''}`);
  setNotice(done.updated?`${done.updated===1?'The sound':`All ${done.updated} sounds`} on the HexBoard ${done.updated===1?'is':'are'} up to date.`:'The HexBoard has no stored sounds.');
 };
 const copyDevicesToBrowser=async(rows:DeviceRow[])=>{
  const sounds=await readDeviceSounds(rows,'Reading'),library=await readLibrary(),placed:LibraryPreset[]=[];
  // Each joins its folder; a name already there gets the next free number.
  for(const [i,r] of sounds.entries()){
   step('Saving to this browser',i,sounds.length);
   const taken=[...library,...placed].filter(x=>presetEngine(x.preset)===engine&&x.folder===r.folder).map(x=>x.preset.name);
   const entry:LibraryPreset={id:crypto.randomUUID(),folder:r.folder,favorite:false,updated:Date.now(),preset:{...r.sound,name:uniqueSoundName(taken,r.sound.name)} as SoundPreset};
   await putLibraryPreset(entry);placed.push(entry);
  }
  await refreshEntries();const folders=new Set(placed.map(p=>p.folder));
  setNotice(`Copied ${placed.length} sound${placed.length===1?'':'s'} into ${folders.size===1?folderName([...folders][0]):`${folders.size} folders`} in this browser.`);
 };
 const exportDevices=async(rows:DeviceRow[])=>{
  const sounds=await readDeviceSounds(rows,'Reading');
  await downloadPack(sounds,`HexBoard ${label} sounds`,(done,total)=>step('Exporting sounds',done,total));
  setNotice(`Exported ${sounds.length} sound${sounds.length===1?'':'s'} with their folders.`);
 };
 const replaceDevice=async(r:DeviceRow)=>{
  const p=await sound();if(!await askOverwrite(r.label.name,`HexBoard Library · ${folderName(r.label.folder)}`,p.name,false))return;
  await installSoundAssets([p]);
  const result=await client!.saveDevicePreset(p,r.id,{name:p.name,folder:r.label.folder,favorite:r.label.favorite},r.medium,undefined,false);
  updateIdentity({folder:r.label.folder,link:{...link,device:{slot:r.id,folder:r.label.folder,medium:r.medium}},...(pendingDevice.current?{}:{saved:soundSignature(p)})});await refreshSaved(r.id,result.error);if(result.error!==7)setNotice(`Replaced ${r.label.name} on the HexBoard.`);saved('device');if(!pendingDevice.current)onSaved?.();
 };
 const favoriteDevice=async(r:DeviceRow)=>{
  const on=!r.label.favorite;if(on&&library.favorites.length>=deviceFavoriteLimit)throw Error(`The HexBoard already has ${deviceFavoriteLimit} favorites. Remove one before adding another.`);
  await client!.relabelDevicePreset(r.id,{name:r.label.name,folder:r.label.folder,favorite:on},r.medium);await library.refresh([folderOf(r.id)]);
 };
 const unfavoriteDevice=async(f:DeviceFavorite)=>{
  // Favorites span engines; read the sound's own label so it stays in its folder.
  await client!.presetCatalog(5,f.slot,f.medium);const l=await client!.presetLabel(f.slot);
  await client!.relabelDevicePreset(f.slot,{name:l.name,folder:l.folder,favorite:false},f.medium);
  if(Math.floor(f.slot/1024)*1024===deviceEngineBase(engine))await library.refresh([folderOf(f.slot)]);else await library.refreshFavorites();
 };
 const organizeDevice=async(r:DeviceRow,name:string,path:string)=>{
  const conflict=library.catalog?.rows.find(row=>row.id!==r.id&&row.label.name===name&&row.label.folder===path);
  const s=await client!.relabelDevicePreset(r.id,{name,folder:path,favorite:r.label.favorite},r.medium);
  if(conflict)await client!.presetCatalog(3,conflict.id,conflict.medium);
  if(link.device?.slot===r.id){updateIdentity({folder:path,link:{...link,device:{slot:s.slot,folder:path,medium:r.medium}}});onRename(name);}
  await library.refresh([...new Set([folderOf(r.id),folderOf(s.slot)])]);setNotice(`Updated ${name} on the HexBoard.`);
 };
 const deleteDevice=async(r:DeviceRow)=>{if(!window.confirm(`Delete “${r.label.name}” from the HexBoard?`))return;await client!.presetCatalog(3,r.id,r.medium);if(link.device?.slot===r.id)updateIdentity({link:{...link,device:undefined}});await library.refresh([folderOf(r.id)]);setNotice(`Deleted ${r.label.name} from the HexBoard.`);};
 const deleteBrowser=async(row:LibraryPreset)=>{if(!window.confirm(`Delete “${row.preset.name}” from this browser?`))return;await removeLibraryPreset(row.id);if(link.browser===row.id)updateIdentity({link:{...link,browser:undefined}});setSelected(v=>v.filter(id=>id!==row.id));await refreshEntries();setNotice(`Deleted ${row.preset.name}.`);};
 /** Deletes the selected HexBoard sounds; the player confirmed them by name. */
 const deleteDevices=async(rows:DeviceRow[])=>{
  const touched=new Set<number>();let deleted=0;
  try{for(const r of rows){step('Deleting sounds from the HexBoard',deleted,rows.length);await client!.presetCatalog(3,r.id,r.medium);touched.add(folderOf(r.id));deleted++;}}
  finally{
   if(link.device&&rows.slice(0,deleted).some(r=>r.id===link.device?.slot))updateIdentity({link:{...link,device:undefined}});
   if(touched.size)await library.refresh([...touched]);
  }
  setNotice(`Deleted ${deleted===1?`“${rows[0].label.name}”`:`${deleted} sounds`} from the HexBoard.`);
 };
 const deleteBrowserMany=async(rows:LibraryPreset[])=>{
  const ids=rows.map(r=>r.id);
  try{for(const [i,r] of rows.entries()){step('Deleting sounds from this browser',i,rows.length);await removeLibraryPreset(r.id);}}
  finally{if(link.browser&&ids.includes(link.browser))updateIdentity({link:{...link,browser:undefined}});setSelected(v=>v.filter(id=>!ids.includes(id)));await refreshEntries();}
  setNotice(`Deleted ${rows.length===1?`“${rows[0].preset.name}”`:`${rows.length} sounds`} from this browser.`);
 };
 const importFiles=(list:File[])=>run(async()=>{
  let added=0,skipped=0,assetsOnly=0;const placed:LibraryPreset[]=[];
  for(const file of list){
   const value:unknown=JSON.parse(await file.text());
   if(await onImportAsset?.(value))continue;
   const rows=await importedSounds(value);
   if(!rows.length){assetsOnly++;continue;}
   const library=await readLibrary();
   for(const row of rows){
    if(presetEngine(row.sound)!==engine){skipped++;continue;}
    // A sound joins its folder; a name already used there gets the next free number.
    const taken=[...library,...placed].filter(r=>presetEngine(r.preset)===engine&&r.folder===row.folder).map(r=>r.preset.name);
    const entry:LibraryPreset={id:crypto.randomUUID(),folder:row.folder,favorite:false,updated:Date.now(),preset:{...row.sound,name:uniqueSoundName(taken,row.sound.name)} as SoundPreset};
    await putLibraryPreset(entry);placed.push(entry);added++;
   }
  }
  await refreshEntries();
  const folders=[...new Set(placed.map(r=>r.folder))];
  if(added){setBrowserFolder(folders.length===1?folders[0]:null);setNotice(`Imported ${added} sound${added===1?'':'s'} into ${folders.length===1?folderName(folders[0]):`${folders.length} folders`}${skipped?`; skipped ${skipped} for another engine`:''}.`);}
  else if(skipped)setError(`No ${label} sounds found. Open the matching engine to import those files.`);
  else if(assetsOnly)setNotice(`Added the file${assetsOnly===1?'':'s'}' tables and attacks to this browser.`);
 });
 /** Opens the sound the HexBoard was last asked to load in the editor. */
 const settleDevice=async()=>{const p=pendingDevice.current;if(!p)return;await onDeviceLoad(p.engine,p.name);pendingDevice.current=undefined;
  // The sound brought its own arpeggiator, velocity and Dynamic JI. Show them now: arriving later, they would count as an edit.
  if(client){publishPerformanceVelocity((await client.status()).preset.velocityEngine);publishPerformanceState(await client.performance());const ji=await client.dynamicJi();if(ji)publishJi(ji);}
  adoptLoaded();
 };
 const close=()=>run(async()=>{await settleDevice();setOpen(false);});

 // Previous, Next and Shuffle, without opening the library. The name shows what
 // loaded, so only a problem gets a message: one for every step would move the bar.
 const stepping=useRef<Stepping|undefined>(undefined),heard=useRef(new Set<string>()),refused=useRef<string|undefined>(undefined);
 useEffect(()=>{refused.current=undefined;},[link]);
 const [browsing,setBrowsing]=useState(false),[stepped,setStepped]=useState(false),[leaving,setLeaving]=useState<StepWay|'init'>();
 const deviceKey=(medium:number,slot:number)=>`device:${medium}:${slot}`;
 const openKey=(list:SoundList)=>list==='browser'?link.browser&&`browser:${link.browser}`:list==='factory'?link.factory&&`factory:${link.factory}`:link.device&&deviceKey(link.device.medium,link.device.slot);
 const stepRows=async(list:SoundList):Promise<NonNullable<Stepping['rows']>>=>
  list==='browser'?filterEntries(mine,null,'').map(row=>({key:`browser:${row.id}`,load:()=>loadBrowser(row,true)}))
  :list==='factory'?filterEntries(factoryRows(engine),null,'').map(row=>({key:`factory:${factoryKey(row)}`,load:()=>loadFactory(row,true)}))
  :[...(await library.read())?.rows??[]].sort(deviceOrder).map(row=>({key:deviceKey(row.medium,row.id),load:()=>loadDevice(row,true)}));
 const lists=stepLists(link,{browser:mine.length>0,device:!!client});
 const startStep=(way:StepWay)=>{
  const state:Stepping={waiting:[way],at:-1};stepping.current=state;setBrowsing(true);setStepped(false);
  run(async()=>{
   let opening:string|undefined,used=lists[0];
   try{
    // The first list with a sound to move to.
    for(const list of lists){
     const rows=await stepRows(list);if(!rows.length)continue;
     // A sound that would not load is stepped past, not tried again.
     const from=refused.current??openKey(list);used=list;
     state.rows=rows;state.at=rows.findIndex(row=>row.key===from);break;
    }
    const rows=state.rows??[],start=state.at;
    for(const move of state.waiting)state.at=stepIndex(rows.map(r=>r.key),state.at,move,heard.current)??state.at;
    if(state.at===start&&state.waiting.length===1){setNotice(`This is the only sound in ${soundListName[used]}.`);return;}
    for(let opened=start;state.at!==opened;){opened=state.at;opening=rows[opened].key;if(await rows[opened].load()===false)refused.current=opening;else setStepped(true);opening=undefined;}
   }catch(error){refused.current=opening;throw error;}
   finally{
    stepping.current=undefined;
    try{await settleDevice();}finally{setBrowsing(false);}
   }
  });
 };
 /** The plain sound every engine starts from, as a new one of the player's own. */
 const initialize=()=>run(async()=>{const row=factoryRows(engine).find(r=>r.preset.name===initPatchName)!;await loadFactory(row,true);updateIdentity({folder:'',link:{}});setNotice('Started from Init Patch.');});
 /** Never saved or loaded, but only a factory sound as it comes: nothing to lose. */
 const untouched=()=>{
  if(identity.saved!==undefined)return false;
  const plain=(p:SoundPreset)=>soundSignature({...p,performance:undefined,velocityEngine:undefined,dynamicJi:undefined}),mark=plain(preset);
  return factoryRows(engine).some(row=>row.preset.name===preset.name&&plain(row.preset)===mark);
 };
 const browse=(way:StepWay)=>{
  const state=stepping.current;
  if(state){if(state.rows)state.at=stepIndex(state.rows.map(r=>r.key),state.at,way,heard.current)??state.at;else state.waiting.push(way);return;}
  if(browsing)return; // The last sound is opening in the editor.
  // Loading clears Undo, so changes that are not saved are never dropped without asking.
  if(!adopt.current&&fingerprint()!==identity.saved&&!untouched())setLeaving(way);else startStep(way);
 };

 // A folder emptied by deleting or moving its sounds is gone: show them all.
 const shownFolder=browserFolder===null||mine.some(r=>browserFolder===favoritesFilter?r.favorite:r.folder===browserFolder)?browserFolder:null;
 const visibleBrowser=filterEntries(mine,shownFolder,browserQuery),visibleIds=visibleBrowser.map(r=>r.id),selectedRows=mine.filter(r=>selected.includes(r.id));
 const visibleFactory=filterEntries(factory,null,factoryQuery);
 const fileInput=<input ref={files} className="hiddenFileInput" type="file" multiple accept=".json" onChange={e=>{const list=[...(e.target.files??[])];e.target.value='';if(list.length)importFiles(list);}}/>;
 const status=<>{library.reading&&!open&&<p role="status" className="muted">{library.reading}</p>}{progress&&<SynthProgress progress={progress}/>}{error&&<p role="alert" className="error">{error}</p>}{!error&&notice&&!(library.reading&&!open)&&<p key={pulse?.count??0} role="status" className="muted" data-pulse={(pulse&&/^(Saved|Replaced)/.test(notice))||undefined}>{notice}</p>}</>;

 const where=<span className="saveState">{unsaved&&<span data-state="pending" title="This sound has changed since it was last saved or loaded.">Unsaved changes</span>}<span key={`browser${pulse?.where==='browser'?pulse.count:''}`} data-pulse={pulse?.where==='browser'||undefined} data-state={linked?'ok':'off'}>{linked?`Browser · ${folderName(linked.folder)}`:'Not in browser'}</span><span key={`device${pulse?.where==='device'?pulse.count:''}`} data-pulse={pulse?.where==='device'||undefined} data-state={link.device?'ok':'off'}>{link.device?`HexBoard · ${folderName(link.device.folder)}`:client?'Not on HexBoard':'Offline'}</span></span>;
 const overwrite=question&&<OverwriteDialog itemLabel="sound" stored={question.stored} where={question.where} name={question.name} onOverwrite={()=>answer('overwrite')} onSaveNew={question.allowNew?()=>answer('new'):undefined} onCancel={()=>answer()}/>;
 const overweight=heavy&&<OverBudgetDialog name={heavy.name} percent={heavy.percent} onOpen={()=>heavy.answer(true)} onCancel={()=>heavy.answer(false)}/>;
 const libraryIdentity=engine===2?'strings-identity':engine===7?'wavetable-identity':undefined;
 const feedback=progress?<SynthProgress progress={progress}/>:working?'Working…':error?<span className="error" role="alert">{error}</span>:notice||undefined;
 return <>
  {fileInput}
  {/* Page level: inside the editor, its sticky toolbars would cover them. */}
  {!open&&(question||leaving||heavy)&&createPortal(<div className={libraryIdentity} style={{display:'contents'}}>{overwrite}{overweight}
   {leaving&&<LeaveSoundDialog name={presetName(preset.name)} onLeave={()=>{const way=leaving;setLeaving(undefined);if(way==='init')initialize();else startStep(way);}} onCancel={()=>setLeaving(undefined)}/>}
  </div>,document.body)}
  <EditorBar itemLabel="Sound"
   library={{open,disabled,buttonRef:launcher,onOpen:()=>{setOpen(true);setError('');setNotice('');}}}
   browse={<SoundStepper list={lists[0]} busy={browsing} disabled={(disabled||working)&&!browsing} loaded={stepped&&!browsing?preset.name:''} onStep={browse}/>}
   identity={<>
    <EditorBarField label="Name" grow mark={unsaved?<UnsavedMark/>:undefined}><input value={preset.name} maxLength={60} disabled={disabled||working} onChange={e=>onRename(e.target.value)}/></EditorBarField>
    <EditorBarField label="Folder"><FolderField value={folder} folders={folders} folderLabel={folderName} maxLength={39} disabled={disabled||working} onChange={folder=>updateIdentity({folder})}/></EditorBarField>
   </>}
   status={<>{where}{!open&&status}</>}
   saveBrowser={{onClick:()=>saveCurrentToBrowser(false),disabled:disabled||working}}
   saveHexBoard={{onClick:saveCurrentToHexBoard,disabled:disabled||working||!client,title:client?undefined:'Connect HexBoard Advanced to save on it'}}
   menu={<>
    <button type="button" disabled={disabled||working} title="Start again from a plain sound" onClick={()=>{if(!adopt.current&&fingerprint()!==identity.saved&&!untouched())setLeaving('init');else initialize();}}>Initialize patch</button>
    <button type="button" disabled={disabled||working} onClick={()=>saveCurrentToBrowser(true)}>Save as new in Browser</button>
    <button type="button" disabled={disabled||working} onClick={()=>run(async()=>{const p=current();await downloadPack([{folder:libraryFolder(folder),sound:p}],p.name);onSaved?.();})}>Export file</button>
    <button type="button" disabled={disabled||working} onClick={()=>files.current?.click()}>Import files…</button>
   </>}/>
  {/* The library opens at page level so it looks the same from every editor. */}
  {open&&<LibraryDialog title="Sound library" eyebrow={label} identity={libraryIdentity} busy={working} onClose={close}
   actions={<>
    <button type="button" aria-haspopup="dialog" disabled={working} onClick={()=>{setFactoryQuery('');setPicker('factory');}}>Factory presets</button>
    {engine===7&&<button type="button" aria-haspopup="dialog" disabled={working} onClick={()=>setPicker('assets')}>Tables &amp; attacks</button>}
    <button type="button" disabled={working} onClick={()=>files.current?.click()}>Import files</button>
   </>}
   hint={mine.length||client?'Select a sound to try it. Drop files here to import.':'Drop sound files here to import.'}
   onFiles={importFiles}
   status={!picker&&feedback}
   overlays={<>
    {!picker&&overwrite}{!picker&&overweight}
    {organizing&&<OrganizeLibraryItemDialog itemLabel="preset" libraryLabel="Browser Library" name={organizing.preset.name} folderPath={organizing.folder} folders={folderCounts(mine).map(([f])=>f)} maxNameLength={60} maxFolderLength={39} normalizeName={presetName} normalizeFolderPath={libraryFolder} folderLabel={folderName}
     findConflict={(name,path)=>{const c=sameName(mine,engine,name,path,organizing.id);return c?{name:c.preset.name,folderPath:c.folder}:null;}}
     onCancel={()=>setOrganizing(undefined)}
     onSave={async(name,path)=>{const row=organizing,c=sameName(mine,engine,name,path,row.id);await putLibraryPreset({...row,folder:path,preset:{...row.preset,name},updated:Date.now()});if(c)await removeLibraryPreset(c.id);await refreshEntries();if(link.browser===row.id){onRename(name);updateIdentity({folder:path});}setNotice(`Updated ${name}.`);return true;}}/>}
    {organizingDevice&&<OrganizeLibraryItemDialog itemLabel="preset" libraryLabel="HexBoard Library" name={organizingDevice.label.name} folderPath={organizingDevice.label.folder} folders={(library.catalog?.folders??[]).filter(f=>f.mask).map(f=>f.name)} maxNameLength={60} maxFolderLength={39} normalizeName={presetName} normalizeFolderPath={libraryFolder} folderLabel={folderName}
     findConflict={(name,path)=>{const c=library.catalog?.rows.find(r=>r.id!==organizingDevice.id&&r.label.name===name&&r.label.folder===path);return c?{name:c.label.name,folderPath:c.label.folder}:null;}}
     onCancel={()=>setOrganizingDevice(undefined)}
     onSave={async(name,path)=>{await operation(()=>organizeDevice(organizingDevice,name,path));return true;}}/>}
   </>}>
   <LibraryColumn title="Browser Library" subtitle="Saved in this browser" count={visibleBrowser.length}>
    {mine.length>0&&<>
    <LibrarySearch label="Search Browser Library" placeholder="Search sounds" value={browserQuery} onChange={setBrowserQuery}/>
    <FolderChips label="Browser Library" rows={mine} folder={shownFolder} favorites onFolder={setBrowserFolder}/>
    <LibraryBulkActions selectedCount={selectedRows.length} visibleCount={visibleIds.length} allVisibleSelected={visibleIds.length>0&&visibleIds.every(id=>selected.includes(id))} transferLabel="Copy to HexBoard" transferDisabled={!client} busy={working} onSelectVisible={on=>setSelected(v=>on?[...new Set([...v,...visibleIds])]:v.filter(id=>!visibleIds.includes(id)))} onClear={()=>setSelected([])} onTransfer={()=>run(()=>copyToHexBoard(selectedRows))} onExport={()=>run(()=>downloadPack(selectedRows.map(r=>({folder:r.folder,favorite:r.favorite,sound:r.preset})),`${label} sounds`,(done,total)=>step('Exporting sounds',done,total)))}
     deletion={{noun:'sound',plural:'sounds',library:'Browser Library',from:'this browser',names:filterEntries(selectedRows,null,'').map(r=>r.preset.name),onDelete:()=>run(()=>deleteBrowserMany(filterEntries(selectedRows,null,'')))}}/>
    </>}
    <LibraryList>
     {visibleBrowser.length===0?<LibraryEmpty>{mine.length&&browserQuery.trim()?`No sounds match “${browserQuery.trim()}”`:mine.length?'No sounds in this folder':'Use Save to Browser to keep your first sound, or start from Factory presets.'}</LibraryEmpty>:visibleBrowser.map(row=><LibraryRow key={row.id} name={row.preset.name} meta={`${folderName(row.folder)}${isPhysicalPreset(row.preset)&&row.preset.sample.enabled?' · Sample':''}`} active={row.id===link.browser} disabled={working} openVerb="Load" onOpen={()=>run(async()=>{await loadBrowser(row);})}
      selection={{checked:selected.includes(row.id),onChange:on=>setSelected(v=>on?[...v,row.id]:v.filter(id=>id!==row.id))}}
      favorite={{on:row.favorite,onToggle:()=>run(async()=>{if(!row.favorite&&entries.filter(e=>e.favorite).length>=browserFavoriteLimit)throw Error(`This browser already has ${browserFavoriteLimit} favorites across all engines. Remove one before adding another.`);await putLibraryPreset({...row,favorite:!row.favorite});await refreshEntries();})}}
      transfer={{label:'→ HexBoard',title:client?'Copy to HexBoard':'Connect a HexBoard to copy',disabled:!client,onClick:()=>run(()=>copyToHexBoard([row]))}}
      menu={<>
       <button type="button" disabled={working} onClick={()=>setOrganizing(row)}>Rename / Move</button>
       <button type="button" onClick={()=>run(()=>downloadPack([{folder:row.folder,favorite:row.favorite,sound:row.preset}],row.preset.name))}>Export file</button>
       <button type="button" className="warning" disabled={working} onClick={()=>run(()=>deleteBrowser(row))}>Delete</button>
      </>}/>)}
    </LibraryList>
   </LibraryColumn>
   <DevicePresetLibrary client={client} library={library} onCopyMany={rows=>run(()=>copyDevicesToBrowser(rows))} onExportMany={rows=>run(()=>exportDevices(rows))} onDeleteMany={rows=>run(()=>deleteDevices(rows))} onUpdateAll={()=>run(updateAll)} medium={medium} onMedium={setMedium} activeSlot={link.device?.slot} busy={working} run={run} onLoad={loadDevice} onLoadFavorite={loadFavorite} onCopy={copyToBrowser} onReplace={replaceDevice} onDelete={deleteDevice} onOrganize={setOrganizingDevice} onFavorite={favoriteDevice} onUnfavorite={unfavoriteDevice}/>
  </LibraryDialog>}
  {open&&picker&&<LibraryDialog title={picker==='factory'?'Factory presets':'Tables & attacks'} eyebrow={label}
   identity={libraryIdentity} columns={1} busy={working} status={feedback} overlays={<>{overwrite}{overweight}</>}
   onClose={()=>setPicker(undefined)}
   actions={picker==='factory'&&engine===7&&client&&<button type="button" disabled={working}
    title="Add missing factory sounds, tables and attacks. Keep existing sounds."
    onClick={()=>run(restoreFactory)}>Restore factory content</button>}>
   {picker==='assets'?<AssetLibraryColumn client={client} busy={working} run={run} onRestoreFactory={client?restoreFactory:undefined} onRegister={registerStored} onNotice={setNotice}/>:
   <LibraryColumn title="Sounds" subtitle="Select to try, or copy to your browser." count={visibleFactory.length}>
    <LibrarySearch label="Search Factory" placeholder="Search factory" value={factoryQuery} onChange={setFactoryQuery}/>
    <LibraryList>
     {visibleFactory.length===0?<LibraryEmpty>No sounds match “{factoryQuery.trim()}”</LibraryEmpty>:visibleFactory.map(row=><LibraryRow key={row.id} name={row.preset.name} meta={engine===7&&row.folder?row.folder:undefined} disabled={working} openVerb="Load" onOpen={()=>run(async()=>{await loadFactory(row);})}
      transfer={{label:'→ Browser',title:'Copy to Browser',onClick:()=>run(async()=>{const entry=await saveBrowser(storedPreset(row.preset),'Factory copies');if(entry){setBrowserQuery('');setBrowserFolder('Factory copies');setNotice(`Copied ${row.preset.name} to Factory copies.`);}})}}
      menu={<button type="button" onClick={()=>run(()=>downloadPack([{folder:row.folder,sound:row.preset}],row.preset.name))}>Export file</button>}/>)}
    </LibraryList>
   </LibraryColumn>}
  </LibraryDialog>}
 </>;
}
