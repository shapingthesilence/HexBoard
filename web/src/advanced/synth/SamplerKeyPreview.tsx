import {useState} from 'react';
import {samplerKeys,type KeyMap} from './sampler/mapping.ts';

/** What a drag carries to a key: a recording from the list, or the sound of another key. */
export const recordingDrag='application/x-hexboard-sampler-recording',keyDrag='application/x-hexboard-sampler-key';

/**
 * The board's playing keys with what each plays. A key takes a recording dragged from the
 * list, sound files dropped from the computer, or the sound of another key dragged onto it.
 */
export function SamplerKeyPreview({map,names,selected,marked,disabled=false,onSelect,onAssign,onFiles,onMove,onClear,onPress,onRelease}:{
 map:KeyMap;names:string[];selected:number;disabled?:boolean;onSelect:(key:number)=>void;
 /** Keys that play the recording in hand, wherever it sits among their sounds. */
 marked?:ReadonlySet<number>;
 onAssign?:(key:number,asset:number)=>void;
 /** Files from the computer, dropped on a key. */
 onFiles?:(key:number,files:File[])=>void;
 /** One key's sound dragged to another. */
 onMove?:(from:number,to:number)=>void;
 onClear?:(key:number)=>void;
 onPress?:(key:number)=>void;onRelease?:(key:number)=>void;
}){
 const [over,setOver]=useState<number>();
 return <div className="sampler-board" role="group" aria-label="HexBoard sample and color assignments" onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setOver(undefined);}}>
  <svg viewBox="0 0 440 510" aria-hidden="true" className="sampler-board-outline"><rect x="2" y="2" width="436" height="506" rx="28"/></svg>
  {samplerKeys.map(k=>{
   const assignment=map[k.key],name=assignment?names[assignment.asset]:undefined,movable=!disabled&&!!assignment&&!!onMove;
   return <button key={k.key} type="button" tabIndex={k.key===selected?0:-1} data-key={k.key} data-over={over===k.key||undefined} data-plays={marked?.has(k.key)||undefined} disabled={disabled}
    draggable={movable}
    onDragStart={e=>{e.dataTransfer.setData(keyDrag,String(k.key));e.dataTransfer.effectAllowed='move';onRelease?.(k.key);}}
    onDragEnter={()=>{if(!disabled)setOver(k.key);}}
    onDragOver={e=>{if(disabled)return;e.preventDefault();e.dataTransfer.dropEffect=e.dataTransfer.types.includes(keyDrag)?'move':'copy';if(over!==k.key)setOver(k.key);}}
    onDrop={e=>{
     e.preventDefault();e.stopPropagation();setOver(undefined);if(disabled)return;
     const files=Array.from(e.dataTransfer.files),recording=e.dataTransfer.getData(recordingDrag),from=e.dataTransfer.getData(keyDrag);
     if(files.length)onFiles?.(k.key,files);
     else if(/^\d+$/.test(from)){if(+from!==k.key)onMove?.(+from,k.key);}
     else if(/^\d+$/.test(recording)&&+recording<names.length)onAssign?.(k.key,+recording);
    }}
    onKeyDown={e=>{
     if((e.key==='Delete'||e.key==='Backspace')&&assignment&&onClear){e.preventDefault();onClear(k.key);return;}
     let next=k;
     if(e.key==='ArrowLeft'||e.key==='ArrowRight'){const row=samplerKeys.filter(candidate=>candidate.row===k.row),at=row.findIndex(candidate=>candidate.key===k.key);next=row[Math.max(0,Math.min(row.length-1,at+(e.key==='ArrowLeft'?-1:1)))];}
     else if(e.key==='ArrowUp'||e.key==='ArrowDown'){const row=samplerKeys.filter(candidate=>candidate.row===k.row+(e.key==='ArrowUp'?-1:1));next=row.sort((a,b)=>Math.abs(a.coordCol-k.coordCol)-Math.abs(b.coordCol-k.coordCol))[0]??k;}
     else return;
     e.preventDefault();onSelect(next.key);e.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-key="${next.key}"]`)?.focus();
    }}
    className="sampler-board-key" style={{left:`${(31+k.column*40+(k.row%2)*20)/440*100}%`,top:`${(25+k.row*35)/510*100}%`,backgroundColor:assignment?.color??'#39434e'}}
    aria-label={`Key ${k.key+1}: ${name??'Unassigned'}${(assignment?.sounds??1)>1?` and ${assignment!.sounds!-1} more`:''}`} aria-pressed={selected===k.key} title={`Key ${k.key+1} · ${name?`${assignment!.asset+1}. ${name}${(assignment!.sounds??1)>1?` and ${assignment!.sounds!-1} more`:''}`:'Empty: drop a sound here'}`}
    onClick={()=>onSelect(k.key)}
    // A key that can be dragged is not captured: the drag ends its sound instead.
    onPointerDown={e=>{if(disabled||!assignment||!onPress)return;if(!movable)e.currentTarget.setPointerCapture(e.pointerId);onPress(k.key);}}
    onPointerUp={()=>onRelease?.(k.key)} onPointerCancel={()=>onRelease?.(k.key)} onPointerLeave={()=>{if(movable)onRelease?.(k.key);}} onLostPointerCapture={()=>onRelease?.(k.key)}>
    <span>{assignment?assignment.asset+1:'·'}{(assignment?.sounds??1)>1&&<small>+{assignment!.sounds!-1}</small>}</span>
   </button>;
  })}
 </div>;
}
