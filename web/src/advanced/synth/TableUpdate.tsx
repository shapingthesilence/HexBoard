// Development only, removed once the producer's sounds use HWT2 tables: the
// one-time prompt that moves tables (and the sounds that use them) to the new
// format, then offers whole recordings for attack clips.
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {PhysicalSynthClient} from './client.ts';
import {applyUpdate,matchOriginal,replacement,scanBoard,scanBrowser,updateDoneKey,type LegacyTable,type Original,type Replacement,type UpdateResult} from './assets/tableUpdate/plan.ts';
import {AttackConversion} from './AttackConversion.tsx';
import {WavetableImporter} from './WavetableImporter.tsx';
import type {TableAsset} from './wavetable/library.ts';
import {renameAsset} from './assets/store.ts';

const dismissedKey='hexboard.tableUpdate.dismissed';
interface Row {table:LegacyTable;replacement?:Replacement;original?:Original;error?:string}
const plural=(n:number,one:string,many=`${one}s`)=>`${n} ${n===1?one:many}`;
function uses(t:LegacyTable){
 const parts=[t.browserSounds.length&&`${plural(t.browserSounds.length,'sound')} in this browser`,t.boardSounds.length&&`${plural(t.boardSounds.length,'sound')} on the HexBoard`,t.draft&&'the sound in the editor'].filter(Boolean);
 return parts.length?`Used by ${parts.join(', ')}`:'No sound uses it';
}
function status(r:Row){
 const x=r.replacement;if(r.error)return r.error;if(!x)return 'Preparing…';
 if(x.kind==='factory')return 'Factory table: replaced by its new version.';
 if(x.kind==='original')return x.added?`Prepared again from ${r.original!.name}.`:'Prepared again from its original WAV, kept in this browser.';
 if(x.kind==='oldCopy')return 'No original WAV here: it will keep its current sound, without the brighter low notes. Add its WAV for those.';
 return 'No original WAV and no copy in this browser. Add its WAV; until then its sounds play Basic Shapes.';
}

/** Lists the tables to update, takes original WAVs, and updates them. */
/** `auto`: opened by the prompt, so it closes by itself when nothing needs updating. */
export function TableUpdate({client,auto,onClose}:{client?:PhysicalSynthClient;auto?:boolean;onClose:(finished:boolean)=>void}){
 const [rows,setRows]=useState<Row[]>(),[busy,setBusy]=useState('Reading sounds…'),[error,setError]=useState(''),[result,setResult]=useState<UpdateResult>();
 const [importing,setImporting]=useState<Row>(),[attacks,setAttacks]=useState<'browser'|'board'>();
 const many=useRef<HTMLInputElement>(null),one=useRef<HTMLInputElement>(null),target=useRef<Row|undefined>(undefined),dialog=useRef<HTMLDivElement>(null);
 useEffect(()=>{dialog.current?.focus();},[]);
 const resolve=async(list:Row[])=>{const next:Row[]=[];for(const r of list){try{next.push({...r,error:undefined,replacement:await replacement(r.table,r.original)});}catch(e){next.push({...r,replacement:{kind:'none'},error:`${r.original?.name??'Its WAV'} could not be prepared: ${e instanceof Error?e.message:String(e)}`});}}return next;};
 useEffect(()=>{let live=true;
  void (async()=>{
   const found=await scanBrowser();
   if(client){setBusy('Reading HexBoard sounds…');try{await scanBoard(client,found,t=>{if(live)setBusy(t);client.boardProgress({label:'Reading sounds',completed:0,total:0});});}finally{client.boardProgress(undefined);}}
   const list=[...found.tables.values()].sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).map(table=>({table}));
   if(auto&&!list.length){if(client)localStorage.setItem(updateDoneKey,'done');onClose(true);return;}
   if(live){setBusy('Preparing tables…');const resolved=await resolve(list);if(live)setRows(resolved);}
  })().catch(e=>{if(live)setError(e instanceof Error?e.message:String(e));}).finally(()=>{if(live)setBusy('');});
  return()=>{live=false;};
 },[client]); // eslint-disable-line react-hooks/exhaustive-deps -- one scan per dialog
 const readFiles=async(files:File[]):Promise<Original[]>=>Promise.all(files.map(async f=>{
  if(!/\.wav$/i.test(f.name))throw Error(`${f.name} is not a WAV file.`);if(f.size>32*1024*1024)throw Error(`${f.name} is over 32 MB.`);
  return {name:f.name,bytes:new Uint8Array(await f.arrayBuffer())};
 }));
 const addMany=async(files:File[])=>{
  if(!files.length||!rows)return;setError('');setBusy('Preparing tables…');
  try{
   const originals=await readFiles(files),changed:Row[]=[],unmatched=new Set(originals.map(o=>o.name));
   for(const r of rows){const o=matchOriginal(r.table,originals);if(o&&r.replacement?.kind!=='factory'){unmatched.delete(o.name);changed.push({...r,original:o});}}
   const resolved=await resolve(changed);setRows(v=>v!.map(r=>resolved.find(x=>x.table===r.table)??r));
   if(unmatched.size)setError(`No table is named like ${[...unmatched].join(', ')}. Use Add WAV… on its row.`);
  }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy('');}
 };
 const addOne=async(row:Row,file?:File)=>{
  if(!file)return;setError('');setBusy('Preparing tables…');
  try{const [o]=await readFiles([file]);const [r]=await resolve([{...row,original:o}]);setRows(v=>v!.map(x=>x.table===row.table?r:x));}
  catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy('');}
 };
 // The import editor's settings replace the ones the table had.
 const imported=(row:Row,asset:TableAsset)=>{setImporting(undefined);
  // The import editor stored it as a copy; it keeps the table's own name.
  if(asset.name!==row.table.name)void renameAsset(asset.id,row.table.name).catch(()=>undefined);
  const named={...asset,name:row.table.name};
  setRows(v=>v!.map(x=>x.table===row.table?{...x,original:{name:row.original?.name??'its WAV',bytes:named.source!,options:named.options},replacement:{kind:'original',asset:{id:named.id,kind:'table',name:named.name,crc:named.crc,descriptor:2,data:named.prepared},source:named.source!,options:named.options,added:true}}:x));
 };
 const apply=async()=>{
  if(!rows)return;setError('');setBusy('Updating…');
  try{
   const r=await applyUpdate(rows.map(x=>({table:x.table,replacement:x.replacement??{kind:'none'}})),client,(text,done,total)=>{setBusy(text);client?.boardProgress({label:'Updating tables',completed:done,total});});
   if(client&&!r.left.length&&!r.failed.length)localStorage.setItem(updateDoneKey,'done');
   setResult(r);
  }catch(e){setError(e instanceof Error?e.message:String(e));}
  finally{client?.boardProgress(undefined);setBusy('');}
 };
 const ready=(rows??[]).filter(r=>r.replacement&&r.replacement.kind!=='none').length,waiting=(rows??[]).filter(r=>r.replacement?.kind==='none'||r.replacement?.kind==='oldCopy').length;
 const close=()=>{if(!busy)onClose(!!result&&!result.left.length&&!result.failed.length);};
 if(attacks)return <AttackConversion client={attacks==='board'?client:undefined} onClose={()=>setAttacks(undefined)} onDone={text=>setError(text)}/>;
 if(importing)return <WavetableImporter initial={{id:'',name:importing.table.name,crc:0,prepared:new Uint8Array(),source:importing.original?.bytes??importing.table.browser?.source,options:importing.original?.options??importing.table.browser?.options??{}}} onUse={asset=>imported(importing,asset)} onClose={()=>setImporting(undefined)}/>;
 return createPortal(<div className="attack-conversion-backdrop" onPointerDown={e=>{if(e.target===e.currentTarget)close();}}>
  <div ref={dialog} tabIndex={-1} className="attack-conversion table-update" role="dialog" aria-modal="true" aria-label="Update wavetables" onKeyDown={e=>{if(e.key==='Escape')close();}}>
   <header><strong>Update wavetables for this firmware</strong><button type="button" aria-label="Close" disabled={!!busy} onClick={close}>×</button></header>
   {!result&&<>
    <p>This HexBoard firmware stores wavetables in a new format: the brightest copy keeps 362 harmonics instead of 256, so notes below C3 keep their top octave, and the darkest copies are cleaner at low Brightness. Tables made before it are prepared again from their original WAVs, then every sound that uses them is saved again, here and on the HexBoard. Each sound's other settings stay as they are.</p>
    <p>Sync already has the WAV for tables imported in this browser. For the others, add the WAV files you imported them from (matched by name), or pick one on its row. A table with no WAV keeps its current sound if this browser has a copy.</p>
    <div className="sample-file-row"><button type="button" disabled={!!busy||!rows} onClick={()=>many.current?.click()}>Add original WAVs…</button>
     <span>{waiting?`${plural(waiting,'table')} without an original WAV`:rows?.length?'Every table has what it needs':''}</span>
     <input ref={many} type="file" multiple accept=".wav,audio/wav" hidden onChange={e=>{const f=[...(e.target.files??[])];e.target.value='';void addMany(f);}}/>
     <input ref={one} type="file" accept=".wav,audio/wav" hidden onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(target.current)void addOne(target.current,f);}}/></div>
   </>}
   {busy&&<p role="status">{busy}</p>}
   {error&&<p className="error" role="alert">{error}</p>}
   {!busy&&rows&&!rows.length&&!result&&<p>Every table {client?'here and on the HexBoard ':'in this browser '}is already in the new format.</p>}
   {!result&&rows&&rows.length>0&&<ul className="attack-conversion-list">{rows.map(r=><li key={r.table.crc} data-kept={r.replacement?.kind==='none'||undefined}>
    <div><strong>{r.table.name}</strong> <small>{uses(r.table)}{r.table.board.length?` · stored on the HexBoard ${r.table.board.map(b=>b.medium==='sd'?'SD card':'flash').join(' and ')}`:''}</small></div>
    <small>{status(r)}</small>
    {r.replacement?.kind!=='factory'&&<div className="attack-conversion-play">
     <button type="button" disabled={!!busy} onClick={()=>{target.current=r;one.current?.click();}}>Add WAV…</button>
     {(r.original||r.table.browser?.source)&&<button type="button" disabled={!!busy} title="Open the table's WAV in the import editor to change its settings" onClick={()=>setImporting(r)}>Settings…</button>}
    </div>}
   </li>)}</ul>}
   {result&&<>
    <p role="status">Updated {plural(result.tables,'table')}: {plural(result.browserSounds,'sound')} in this browser{client?` and ${plural(result.boardSounds,'sound')} on the HexBoard`:''} saved again.{result.left.length?` Left as they were, waiting for their WAV: ${result.left.join(', ')}.`:''}</p>
    {result.failed.length>0&&<p className="error" role="alert">Not updated: {result.failed.join('; ')}</p>}
    <p><strong>Next: attack samples.</strong> Sounds that play a trimmed attack clip can play the whole recording it was cut from instead, with settings that sound the same. Add the original recordings for clips no factory recording contains.</p>
    <div className="sample-file-row"><button type="button" onClick={()=>setAttacks('browser')}>Use whole recordings in this browser…</button>{client&&<button type="button" onClick={()=>setAttacks('board')}>Use whole recordings on the HexBoard…</button>}</div>
   </>}
   <footer className="sample-actions">
    {!result&&<><button type="button" disabled={!!busy} onClick={()=>{sessionStorage.setItem(dismissedKey,'1');onClose(false);}}>Not now</button>
     <button type="button" className="primary" disabled={!!busy||!ready} onClick={()=>void apply()}>{ready?`Update ${plural(ready,'table')}`:'Nothing to update yet'}</button></>}
    {result&&<button type="button" className="primary" onClick={close}>Done</button>}
   </footer>
  </div></div>,document.querySelector('dialog[open]')??document.body);
}

/** Opens the update once per session: when this browser holds tables in the
 * earlier format, and on the first connection to a HexBoard until it is done. */
export function TableUpdatePrompt({client}:{client?:PhysicalSynthClient}){
 const [open,setOpen]=useState<'browser'|'board'>(),checked=useRef<'browser'|'board'|undefined>(undefined);
 useEffect(()=>{
  if(open||sessionStorage.getItem(dismissedKey))return;
  if(client&&localStorage.getItem(updateDoneKey)!=='done'&&checked.current!=='board'){checked.current='board';setOpen('board');return;}
  if(!client&&!checked.current){checked.current='browser';void scanBrowser().then(f=>{if(f.tables.size)setOpen('browser');}).catch(()=>undefined);}
 },[client,open]);
 return open?<TableUpdate auto client={open==='board'?client:undefined} onClose={()=>setOpen(undefined)}/>:null;
}
