import {useEffect,useState} from 'react';
import {LibraryChip,LibraryChips,LibraryColumn,LibraryEmpty,LibraryList,LibraryRow,LibrarySearch} from '../../components/Library.tsx';
import type {PhysicalSynthClient} from './client.ts';
import type {AssetKind} from './assets/assets.ts';
import type {BoardAsset} from './assets/board.ts';
import {currentFactoryAssets} from './assets/factory.ts';
import {getAsset,listAssets,removeAsset,renameAsset} from './assets/store.ts';
import {attackKey,boardAssetUse,type BoardAssetUse} from './assets/boardUse.ts';
import {AttackConversion} from './AttackConversion.tsx';
import {convertibleSounds,conversionReviewedKey} from './assets/attackConvertBrowser.ts';
type Source='browser'|'flash'|'sd';
interface Row {id:string;kind:AssetKind;name:string;collection?:string;factory:boolean;crc?:number;descriptor?:number}
const flashNotReady='The HexBoard’s internal flash is not set up for assets yet. Keep them on the SD card, or choose Internal flash under Audio storage and initialize it (that erases anything stored in the flash’s asset area).';
const kinds:{value:AssetKind;label:string}[]=[{value:'table',label:'Tables'},{value:'attack',label:'Attacks'}];
/** Tables and attack samples: in this browser, or on either HexBoard medium.
 * Nothing is erased unless asked; a sound that uses an erased asset loads
 * with a notice. `onRestoreFactory` puts back missing factory assets and sounds.
 * The board answers its asset library only with the synth stopped, so every
 * board action holds the live sound and plays it again afterwards; the column
 * opens on this browser, so browsing sounds never interrupts playing. */
export function AssetLibraryColumn({client,busy,run,onRestoreFactory,onRegister,onNotice}:{client?:PhysicalSynthClient;busy:boolean;run:(fn:()=>Promise<void>)=>void;onRestoreFactory?:()=>Promise<void>;onRegister?:(medium:'sd'|'flash')=>Promise<number>;onNotice:(text:string)=>void}){
 const [source,setSource]=useState<Source>('browser'),[kind,setKind]=useState<AssetKind>('table'),[query,setQuery]=useState(''),[rows,setRows]=useState<Row[]>(),[reading,setReading]=useState(false),[problem,setProblem]=useState(''),[use,setUse]=useState<BoardAssetUse>(),[unusedOnly,setUnusedOnly]=useState(false);
 const board=source!=='browser';
 // Sounds still playing their own attack clips: offered whole recordings once.
 const [converting,setConverting]=useState(false),[clipSounds,setClipSounds]=useState(0),[reviewed,setReviewed]=useState(()=>!!localStorage.getItem(conversionReviewedKey));
 useEffect(()=>{if(!board&&!converting)void convertibleSounds().then(r=>setClipSounds(r.length)).catch(()=>{});},[board,converting]);
 // Stops the synth for the board's asset library, then plays the live sound again.
 const onBoard=<T,>(work:()=>Promise<T>)=>client!.holdingLiveSound(work);
 const read=async()=>{
  setProblem('');
  if(!board){const own=await listAssets();setRows([...currentFactoryAssets().map(a=>({...a,factory:true})),...own.map(a=>({...a,factory:false}))]);return;}
  if(!client){setRows(undefined);return;}
  setReading(true);
  try{
   const listed:BoardAsset[]=await onBoard(async()=>{
    try{return await client.boardAssets(source);}
    catch(error){
     // Internal flash holds no assets until it is initialized: say so rather than relay the refusal.
     if(source==='flash'&&!await client.assetStorage('flash').then(()=>true,()=>false))throw Error(flashNotReady);
     throw error;
    }
   });
   setRows(listed);
  }
  catch(error){setRows([]);setProblem(error instanceof Error&&error.message===flashNotReady?flashNotReady:`Could not read the HexBoard asset library${error instanceof Error?`: ${error.message}`:'.'}`);}
  finally{setReading(false);}
 };
 // A board read runs as a library operation, so no sound loads meanwhile.
 useEffect(()=>{if(board&&!client)setSource('browser');else if(board)run(read);else void read();},[source,client]); // eslint-disable-line react-hooks/exhaustive-deps -- one read per place
 const q=query.trim().toLowerCase();
 // No stored sound and not the held one uses it (known after Check use, on the board only).
 const unused=(r:Row)=>!!use&&board&&r.crc!==undefined&&(r.kind==='table'?!use.tables.has(r.crc>>>0):!use.attacks.has(attackKey(r.crc,r.descriptor??0)));
 const shown=(rows??[]).filter(r=>r.kind===kind&&(!unusedOnly||unused(r))&&(!q||`${r.name} ${r.collection??''}`.toLowerCase().includes(q))).sort((a,b)=>Number(b.factory)-Number(a.factory)||(a.collection??'').localeCompare(b.collection??'')||a.name.localeCompare(b.name,undefined,{numeric:true}));
 const where=source==='browser'?'this browser':source==='flash'?'the HexBoard’s internal flash':'the HexBoard’s SD card';
 const rename=(row:Row)=>run(async()=>{
  const name=window.prompt(`Rename “${row.name}”`,row.name)?.trim();if(!name||name===row.name)return;
  if(board)await onBoard(()=>client!.renameBoardAsset(source,row.id,name));else await renameAsset(row.id,name);
  await read();onNotice(`Renamed ${row.name} to ${name}.`);
 });
 const erase=(row:Row)=>run(async()=>{
  if(!window.confirm(`Erase “${row.name}” from ${where}? Sounds that use it will load without it until it is installed again.${row.factory?' Restore factory content puts it back.':''}`))return;
  if(board)await onBoard(()=>client!.eraseBoardAsset(source,row.id));else await removeAsset(row.id);
  await read();onNotice(`Erased ${row.name} from ${where}.`);
 });
 const copyToBoard=(row:Row)=>run(async()=>{
  const asset=await getAsset(row.id);if(!asset)throw Error(`“${row.name}” is no longer in this browser.`);
  const medium=await onBoard(()=>client!.installBoardAsset(asset,'flash',row.factory));onNotice(`Copied ${row.name} to the HexBoard ${medium==='flash'?'internal flash':'SD card'}.`);
 });
 return <LibraryColumn title="Assets" subtitle={`Tables and attack samples in ${where}`} count={shown.length}
  actions={<button type="button" disabled={busy||reading} title="Read the assets again" onClick={()=>run(read)}>Refresh</button>}>
  <LibrarySearch label="Search assets" placeholder="Search assets" value={query} onChange={setQuery}>
   <select aria-label="Where the assets are" value={source} disabled={busy||reading} onChange={e=>setSource(e.target.value as Source)}>
    <option value="browser">This browser</option>
    <option value="flash" disabled={!client}>HexBoard flash</option>
    <option value="sd" disabled={!client}>HexBoard SD card</option>
   </select>
  </LibrarySearch>
  <LibraryChips label="Asset kinds">{kinds.map(k=><LibraryChip key={k.value} label={k.label} count={(rows??[]).filter(r=>r.kind===k.value).length} active={kind===k.value&&!unusedOnly} onClick={()=>{setKind(k.value);setUnusedOnly(false);}}/>)}
   {board&&use&&<LibraryChip label="Unused" count={(rows??[]).filter(r=>r.kind===kind&&unused(r)).length} active={unusedOnly} onClick={()=>setUnusedOnly(v=>!v)}/>}</LibraryChips>
  {!board&&<div className="libraryAssetActions">
   <button type="button" disabled={busy||reading} title="Let sounds in this browser that play their own trimmed attack clip play the whole recording it came from, with settings that sound the same" onClick={()=>setConverting(true)}>Use whole recordings…</button>
   {clipSounds>0&&!reviewed&&<small role="status">{clipSounds} sound{clipSounds===1?' plays its':'s play their'} own attack clip. <button type="button" onClick={()=>setConverting(true)}>Review</button><button type="button" onClick={()=>{localStorage.setItem(conversionReviewedKey,'dismissed');setReviewed(true);}}>Not now</button></small>}
  </div>}
  {converting&&<AttackConversion client={board?client:undefined} onClose={()=>{setConverting(false);setReviewed(!!localStorage.getItem(conversionReviewedKey));void read();}} onDone={onNotice}/>}
  {client&&<div className="libraryAssetActions">
   {onRestoreFactory&&<button type="button" disabled={busy||reading} title="Install any missing factory table, attack or sound on the HexBoard. Sounds you changed are kept." onClick={()=>run(async()=>{await onRestoreFactory();if(board)await read();})}>Restore factory content</button>}
   {board&&<button type="button" disabled={busy||reading} title="Read every Wavetable sound on the HexBoard to mark the assets none of them uses" onClick={()=>run(async()=>{setReading(true);try{const found=await onBoard(()=>boardAssetUse(client!,n=>onNotice(`Reading sounds on the HexBoard (${n})…`)));setUse(found);onNotice(`${found.sounds} HexBoard sound${found.sounds===1?'':'s'} read${found.unreadable?`, ${found.unreadable} could not be read`:''}. Unused assets are marked.`);}finally{setReading(false);}})}>Check use</button>}
   {board&&<button type="button" disabled={busy||reading} title="Let sounds on the HexBoard that play their own trimmed attack clip play the whole recording it came from, with settings that sound the same. Reads and saves each sound." onClick={()=>setConverting(true)}>Use whole recordings…</button>}
   {board&&onRegister&&<button type="button" disabled={busy||reading} title="List tables and attacks stored before the asset library, so the HexBoard can offer them" onClick={()=>run(async()=>{const n=await onBoard(()=>onRegister(source));await read();onNotice(n?`Added ${n} stored asset${n===1?'':'s'} to the HexBoard library.`:'Every stored asset Sync recognises is already listed.');})}>Find stored assets</button>}
  </div>}
  {reading&&<p className="libraryReading" role="status">Reading the HexBoard asset library…</p>}
  {!reading&&problem&&<p className="libraryReading error" role="alert">{problem}</p>}
  <LibraryList busy={busy||reading}>
   {shown.length===0?<LibraryEmpty>{reading?'Reading…':q?`No assets match “${query.trim()}”`:board?'No assets listed on this medium yet':'Import a table or attack sample to keep it here'}</LibraryEmpty>
   :shown.map(row=><LibraryRow key={row.id} name={row.name} meta={[unused(row)?'Unused':'',row.factory?'Factory':'',row.collection??''].filter(Boolean).join(' · ')||undefined} disabled={busy} openVerb="Show" onOpen={()=>onNotice(`${row.name}: ${row.kind==='table'?'table':'attack sample'}${row.collection?` from ${row.collection}`:''}${row.factory?', factory':''}. Identity ${row.id}.`)}
     transfer={!board&&client?{label:'→ HexBoard',title:'Copy to the HexBoard asset library',onClick:()=>copyToBoard(row)}:undefined}
     menu={board||!row.factory?<>
      {!row.factory&&<button type="button" disabled={busy} onClick={()=>rename(row)}>Rename</button>}
      <button type="button" className="warning" disabled={busy} onClick={()=>erase(row)}>Erase</button>
     </>:undefined}/>)}
  </LibraryList>
 </LibraryColumn>;
}
