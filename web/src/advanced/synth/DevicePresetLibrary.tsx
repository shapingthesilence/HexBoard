import {useEffect,useRef,useState} from 'react';
import {deviceFavoriteLimit,type PhysicalSynthClient,type DevicePresetLabel,type DevicePresetFolder,type DeviceFavorite} from './client.ts';
import {folderName} from './presetLibrary.ts';
import {LibraryChip,LibraryChips,LibraryColumn,LibraryEmpty,LibraryList,LibraryRow,LibrarySearch} from '../../components/Library.tsx';
import {LibraryBulkActions} from '../../components/LibraryBulkActions.tsx';
// Catalog groups 1 and 2 held the retired Juno and DX7 sounds.
export const deviceEngineBase=(engine:number)=>(engine===7?3:0)*1024;
export const folderFull=(mask:number)=>mask===0xffffffff;
const occupied=(mask:number)=>{let n=0;for(let m=mask>>>0;m;m&=m-1)n++;return n;};
export type DeviceMedium=0|1|2;
export const deviceFolderLimit=32,devicePresetsPerFolder=32;
export interface DeviceRow {id:number;label:DevicePresetLabel;medium:1|2}
const engineLabel=(engine:number)=>engine===7?'LunaWave':'SkyBow';
/** Every HexBoard library holds up to 32 folders of 32 items; explain a save that would exceed either limit. */
export function deviceFolderProblem(folders:DevicePresetFolder[],path:string){
 const used=folders.filter(f=>f.mask),target=used.find(f=>f.name===path);
 if(target)return folderFull(target.mask)?`“${path||'Unfiled'}” already holds ${devicePresetsPerFolder} presets. Choose another folder.`:undefined;
 return used.length>=deviceFolderLimit?`The HexBoard already has ${deviceFolderLimit} folders for this engine. Choose an existing folder with space.`:undefined;
}

/** Refuses sounds that would not fit; `held` has one entry for each sound stored. */
export function checkDeviceSpace(held:{folder:string}[],adding:{folder:string}[]){
 const counts=new Map<string,number>();for(const r of held)counts.set(r.folder,(counts.get(r.folder)??0)+1);
 const extra=new Map<string,number>();for(const r of adding)extra.set(r.folder,(extra.get(r.folder)??0)+1);
 for(const [path,n] of extra)if((counts.get(path)??0)+n>devicePresetsPerFolder)throw Error(`“${folderName(path)}” would hold ${(counts.get(path)??0)+n} sounds on the HexBoard; a folder holds ${devicePresetsPerFolder}. Nothing was copied.`);
 const folders=new Set([...counts.keys(),...extra.keys()]);
 if(folders.size>deviceFolderLimit)throw Error(`These sounds need ${folders.size} folders on the HexBoard; it holds ${deviceFolderLimit} for each engine. Nothing was copied.`);
}

/** `unread` lists folders the HexBoard holds but could not be read this time. */
interface DeviceCatalog {medium:1|2;folders:DevicePresetFolder[];rows:DeviceRow[];unread:number[]}
// One read per engine and storage choice per page visit; later changes re-read only their folders.
const catalogs=new Map<string,DeviceCatalog>();
// Folders that changed while the library was closed, read again when it is next needed.
const stale=new Map<string,Set<number>>();
/** Sounds were stored without the library: read everything again when it next opens. */
export function forgetDeviceLibraries(){catalogs.clear();stale.clear();}
/** The order the HexBoard Library lists sounds in. */
export const deviceOrder=(a:DeviceRow,b:DeviceRow)=>a.label.folder.localeCompare(b.label.folder)||a.label.name.localeCompare(b.label.name,undefined,{numeric:true});

/** The HexBoard catalog for one engine, read in full so every folder can be browsed at once.
 * Reading pauses the synth (storage is maintenance work), so it stops once and restarts after.
 * It is read when the library opens, or by the first `read` while it is closed. */
export function useDeviceLibrary(client:PhysicalSynthClient|undefined,engine:number,medium:DeviceMedium,open:boolean){
 const key=`${engine}:${medium}`;
 const [catalog,setCatalog]=useState<DeviceCatalog|undefined>(()=>catalogs.get(key)),[favorites,setFavorites]=useState<DeviceFavorite[]>([]),[reading,setReading]=useState(''),[problem,setProblem]=useState('');
 const live=useRef(true);useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 const publish=(value:DeviceCatalog)=>{catalogs.set(key,value);if(live.current)setCatalog(value);};
 const readFolder=async(index:number,m:DeviceMedium,force:boolean)=>{let rows:{id:number;label:DevicePresetLabel}[]=[];const state=await client!.browsePresetFolder(deviceEngineBase(engine)+index*32,m,()=>{},r=>{rows=r;},force);return {state,rows};};
 const paused=async(work:()=>Promise<void>)=>{
  const status=await client!.status(),resume=status.state!=='stopped';if(resume)await client!.stopAndWait();
  try{await work();}finally{if(resume)await client!.start(status.instrument);if(live.current)setReading('');}
 };
 /** Read the directory, then the given folders (every occupied one when omitted).
  * A folder that cannot be read is noted and the rest are still read: one bad
  * folder must not leave every other folder looking empty. */
 const readNow=async(only?:number[],force=true)=>{
  if(!client){catalogs.delete(key);return;}
  if(live.current)setProblem('');
  await paused(async()=>{
   if(live.current)setReading('Reading HexBoard folders…');
   let actual:1|2|undefined;
   const read=async(index:number)=>{const result=await readFolder(index,actual??medium,force);actual=result.state.medium===2?2:1;return result;};
   // The first read also selects the engine whose folders the directory lists.
   const firstIndex=only?.[0]??0;let first:Awaited<ReturnType<typeof read>>|undefined,failure:unknown;
   try{first=await read(firstIndex);}catch(error){failure=error;}
   const folders=await client.presetFolders();
   const wanted=(only??folders.filter(f=>f.mask).map(f=>f.index)).filter(i=>folders[i]?.mask);
   // Nothing could be read and nothing is listed: the storage itself is unavailable.
   if(failure&&!wanted.length)throw failure;
   if(only)for(const index of only)stale.get(key)?.delete(index);else stale.delete(key);
   const previous=catalogs.get(key),shown=():1|2=>actual??(medium===1?1:previous?.medium??2);
   const keep=only&&previous&&(actual===undefined||previous.medium===actual);
   let rows=keep?previous.rows.filter(r=>!only.includes(Math.floor(r.id/32)%32)):[];
   let unread=keep?previous.unread.filter(i=>!only.includes(i)):[];
   publish({medium:shown(),folders,rows,unread});
   for(const [n,index] of wanted.entries()){
    if(live.current)setReading(`Reading folder ${n+1} of ${wanted.length}…`);
    try{
     const result=index===firstIndex&&first?first:await read(index);
     rows=[...rows,...result.rows.map(r=>({...r,medium:shown()}))];
    }catch(error){failure=error;unread=[...unread,index];}
    publish({medium:shown(),folders,rows,unread});
   }
   if(unread.length&&live.current){
    const names=unread.map(i=>`“${folderName(folders[i]?.name??'')}”`).join(', ');
    setProblem(`Could not read ${names} from the HexBoard${failure instanceof Error?`: ${failure.message}`:'.'} The sounds are still stored. Refresh to try again.`);
   }
  });
  if(live.current)setFavorites(await client.presetFavorites());
 };
 const refresh=async(only?:number[],force=true)=>{
  if(open||!client)return readNow(only,force);
  // Changed while closed: nobody is looking, so leave the synth playing.
  if(!only)catalogs.delete(key);
  else if(catalogs.has(key))stale.set(key,new Set([...(stale.get(key)??[]),...only]));
 };
 /** The whole catalog, reading only what is not known yet. */
 const read=async()=>{
  const changed=stale.get(key);
  if(!catalogs.has(key))await readNow(undefined,false);
  else if(changed?.size)await readNow([...changed]);
  return catalogs.get(key);
 };
 const refreshFavorites=async()=>{if(client&&live.current)setFavorites(await client.presetFavorites());};
 useEffect(()=>{
  if(!client||!open)return;
  if(catalogs.has(key)&&!stale.get(key)?.size){setCatalog(catalogs.get(key));void refreshFavorites().catch(()=>{});}
  else void read().catch(error=>{if(live.current){setReading('');setProblem(`Could not read the HexBoard library${error instanceof Error?`: ${error.message}`:'.'}`);}});
 },[client,key,open]); // eslint-disable-line react-hooks/exhaustive-deps -- one read per engine/storage
 return {catalog,favorites,reading,problem,refresh,read,refreshFavorites};
}
export type DeviceLibrary=ReturnType<typeof useDeviceLibrary>;

export function DevicePresetLibrary({client,library,medium,onMedium,activeSlot,busy=false,run,onLoad,onLoadFavorite,onCopy,onCopyMany,onExportMany,onDeleteMany,onUpdateAll,onReplace,onDelete,onOrganize,onFavorite,onUnfavorite}:{onUpdateAll?:()=>void;onCopyMany?:(rows:DeviceRow[])=>void;onExportMany?:(rows:DeviceRow[])=>void;onDeleteMany?:(rows:DeviceRow[])=>void;client?:PhysicalSynthClient;library:DeviceLibrary;medium:DeviceMedium;onMedium:(m:DeviceMedium)=>void;activeSlot?:number;busy?:boolean;run:(fn:()=>Promise<void>)=>void;onLoad:(row:DeviceRow)=>Promise<void>;onLoadFavorite:(favorite:DeviceFavorite)=>Promise<void>;onCopy:(row:DeviceRow)=>Promise<void>;onReplace:(row:DeviceRow)=>Promise<void>;onDelete:(row:DeviceRow)=>Promise<void>;onOrganize:(row:DeviceRow)=>void;onFavorite:(row:DeviceRow)=>Promise<void>;onUnfavorite:(favorite:DeviceFavorite)=>Promise<void>}){
 const [chosenFolder,setFolder]=useState<number|'all'|'favorites'>('all'),[query,setQuery]=useState(''),[selected,setSelected]=useState<string[]>([]);
 const rowKey=(r:DeviceRow)=>`${r.medium}:${r.id}`;
 if(!client)return <LibraryColumn title="HexBoard Library" subtitle="Saved on your HexBoard"><p className="libraryEmpty">Connect to see your saved sounds</p></LibraryColumn>;
 const {catalog,favorites,reading,problem}=library,blocked=busy||!!reading,unread=catalog?.unread??[],shown=(catalog?.folders??[]).filter(f=>f.mask).sort((a,b)=>a.name.localeCompare(b.name));
 // A folder emptied by deleting or moving its sounds is gone: show them all.
 const folder=typeof chosenFolder==='number'&&catalog&&!shown.some(f=>f.index===chosenFolder)?'all':chosenFolder;
 const q=query.trim().toLowerCase(),match=(text:string)=>!q||text.toLowerCase().includes(q);
 const rows=(catalog?.rows??[]).filter(r=>(folder==='all'||Math.floor(r.id/32)%32===folder)&&match(`${r.label.name} ${r.label.folder}`)).sort(deviceOrder);
 const visible=rows.map(rowKey),chosen=(catalog?.rows??[]).filter(r=>selected.includes(rowKey(r)));
 const starred=favorites.filter(f=>(f.engine===2||f.engine===7)&&match(f.name)),count=folder==='favorites'?starred.length:rows.length;
 const chip=(key:typeof folder,label:string,n:string)=><LibraryChip key={String(key)} label={label} count={n} active={folder===key} onClick={()=>setFolder(key)}/>;
 return <LibraryColumn title="HexBoard Library" subtitle={catalog?`${catalog.medium===2?'SD card':'Internal flash'} · ${shown.length}/${deviceFolderLimit} folders`:'Saved on your HexBoard'} count={count}
  actions={<>
   {/* Development only, with assets/boardSoundUpdate.ts. */}
   {onUpdateAll&&<button type="button" disabled={blocked} title="Rewrite every sound stored on the HexBoard in its current file format. No sound changes and none is loaded." onClick={onUpdateAll}>Update sounds</button>}
   <button type="button" disabled={blocked} title="Read the library from the HexBoard again" onClick={()=>run(()=>library.refresh())}>Refresh</button>
  </>}>
  <LibrarySearch label="Search HexBoard Library" placeholder="Search sounds" value={query} onChange={setQuery}><select aria-label="HexBoard storage" value={medium} disabled={blocked} onChange={e=>{onMedium(+e.target.value as DeviceMedium);setFolder('all');}}><option value={0}>SD preferred</option><option value={2}>SD card</option><option value={1}>Internal flash</option></select></LibrarySearch>
  <LibraryChips label="HexBoard Library folders">
   {chip('all','All',String(catalog?.rows.length??0))}
   {chip('favorites','★ Favorites',`${favorites.filter(f=>f.engine===2||f.engine===7).length}/${deviceFavoriteLimit}`)}
   {shown.map(f=>chip(f.index,folderName(f.name),unread.includes(f.index)?'!':`${occupied(f.mask)}/${devicePresetsPerFolder}`))}
  </LibraryChips>
  {folder!=='favorites'&&(onCopyMany||onExportMany)&&<LibraryBulkActions selectedCount={chosen.length} visibleCount={visible.length} allVisibleSelected={visible.length>0&&visible.every(k=>selected.includes(k))} transferLabel="Copy to Browser" busy={blocked}
   onSelectVisible={on=>setSelected(v=>on?[...new Set([...v,...visible])]:v.filter(k=>!visible.includes(k)))} onClear={()=>setSelected([])}
   onTransfer={()=>{onCopyMany?.(chosen);setSelected([]);}} onExport={()=>onExportMany?.(chosen)}
   deletion={onDeleteMany?{noun:'sound',plural:'sounds',library:'HexBoard Library',from:'your HexBoard',names:[...chosen].sort(deviceOrder).map(r=>r.label.name),onDelete:()=>{const rows=[...chosen].sort(deviceOrder);setSelected(v=>v.filter(k=>!rows.some(r=>rowKey(r)===k)));onDeleteMany(rows);}}:undefined}/>}
  {reading&&<p className="libraryReading" role="status">{reading}</p>}
  {!reading&&problem&&<p className="libraryReading error" role="alert">{problem}</p>}
  <LibraryList busy={blocked}>
   {folder==='favorites'?(starred.length===0?<LibraryEmpty>{favorites.length?`No favorites match “${query.trim()}”`:'Star up to 32 HexBoard sounds from any engine to collect them here'}</LibraryEmpty>:starred.map(f=><LibraryRow key={`${f.medium}:${f.slot}`} name={f.name} meta={`${engineLabel(f.engine)} · ${f.medium===2?'SD card':'Internal flash'}`} active={f.slot===activeSlot} disabled={blocked} openVerb="Load" onOpen={()=>run(()=>onLoadFavorite(f))}
     favorite={{on:true,onToggle:()=>run(()=>onUnfavorite(f))}}/>))
   :rows.length===0?<LibraryEmpty>{reading?'Reading sound names…':typeof folder==='number'&&unread.includes(folder)?'This folder could not be read. Refresh to try again.':q?`No sounds match “${query.trim()}”`:shown.length?'No sounds in this folder':'Use Save to HexBoard to create your first folder'}</LibraryEmpty>:rows.map(r=><LibraryRow key={r.id} name={r.label.name} meta={folderName(r.label.folder)} active={r.id===activeSlot} disabled={blocked} openVerb="Load" onOpen={()=>run(()=>onLoad(r))}
    selection={onCopyMany||onExportMany?{checked:selected.includes(rowKey(r)),onChange:on=>setSelected(v=>on?[...v,rowKey(r)]:v.filter(k=>k!==rowKey(r)))}:undefined}
    favorite={{on:r.label.favorite,onToggle:()=>run(()=>onFavorite(r))}}
    transfer={{label:'→ Browser',title:'Copy to Browser',onClick:()=>run(()=>onCopy(r))}}
    menu={<>
     <button type="button" disabled={blocked} onClick={()=>onOrganize(r)}>Rename / Move</button>
     <button type="button" disabled={blocked} onClick={()=>run(()=>onReplace(r))}>Replace with current sound</button>
     <button type="button" className="warning" disabled={blocked} onClick={()=>run(()=>onDelete(r))}>Delete</button>
    </>}/>)}
  </LibraryList>
 </LibraryColumn>;
}
