import {DragField} from "../../components/DragField.tsx";
import {useState} from 'react';
import {SynthPopover} from './SynthPopover.tsx';
import {jiDrifts,jiInUse,jiLeaders,jiMovements,jiSourceNames,ratioLimits,ratioName,ratioTable,type JiEdit,type JiState} from './dynamicJi.ts';
import type {JiSettings} from './jiSettings.mjs';
type Props={state:JiState;connected:boolean;disabled?:boolean;onEdit:(edit:JiEdit)=>void};
const movementHints=['Held notes keep sliding into tune as the harmony changes.','A new note finds its place for a moment, then stays.','A note is tuned as it starts, then left alone.'];
const driftHints=['The harmony may wander from the tuning.','Pulled back slowly.','Pulled back sooner.','Every chord is centred on the tuning.','Wanders while you play, home after a second of quiet.'];
const leaderHints=['Every note tunes to every other.','The bass holds and the rest tune to it.','The rest tune to the note you played first.'];
/** Dynamic JI beside the arpeggiator: the player's switch, then whose settings move the notes and the tuning's ratios. */
export function DynamicJiControl({state,connected,disabled=false,onEdit}:Props){
 const [open,setOpen]=useState(false),ratios=ratioName(state.ratios,state.tables);
 return <><div className={`arp-access${state.on?' enabled':''}`}>
  <button type="button" className="arp-power" aria-label="Dynamic JI" aria-pressed={state.on} disabled={disabled||!connected} title={connected?'Tune the chords you hold to pure intervals, with every sound':'Connect HexBoard to switch Dynamic JI on'} onClick={()=>onEdit({switch:!state.on})}><span className="arp-led"/>JI</button>
  <button type="button" className="arp-open" aria-label="Dynamic JI settings" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={()=>setOpen(true)}>{connected&&<span>{ratios}</span>}<small>{state.own?'Mine':'From sound'}</small><span aria-hidden="true">⌄</span></button>
 </div>{open&&<DynamicJiPanel state={state} connected={connected} disabled={disabled} onEdit={onEdit} onClose={()=>setOpen(false)}/>}</>;
}
export function DynamicJiPanel({state,connected,disabled=false,onEdit,onClose}:Props&{onClose:()=>void}){
 const ji=jiInUse(state),change=(next:Partial<JiSettings>)=>{const settings={...ji,...next};onEdit(state.own?{mine:settings}:{sound:settings});};
 const choose=(label:string,key:'movement'|'drift'|'leader',names:string[],hints:string[])=><label className="arp-field"><span>{label}</span><select value={ji[key]} disabled={disabled} onChange={e=>change({[key]:Number(e.target.value)})}>{names.map((name,i)=><option key={name} value={i}>{name}</option>)}</select><small>{hints[ji[key]]}</small></label>;
 const route=(target:'purityRoutes'|'glideRoutes',source:number)=><td key={target}><div className="arp-number"><DragField value={ji[target][source]/10} min={-100} max={100} step={5} reset={0} disabled={disabled} onDrag={n=>change({[target]:ji[target].map((v,i)=>i===source?Math.round(n*10):v)})}><input type="number" min={-100} max={100} step={5} aria-label={`${jiSourceNames[source]} moves ${target==='purityRoutes'?'Purity':'Retune'}`} disabled={disabled} value={ji[target][source]/10}
  onChange={e=>{if(e.target.value==='')return;const depth=Math.max(-1000,Math.min(1000,Math.round(Number(e.target.value)*10)));change({[target]:ji[target].map((v,i)=>i===source?depth:v)});}}/></DragField><span>%</span></div></td>;
 return <SynthPopover title="Dynamic JI" className="ji-popover" onClose={onClose}>
  <p className="ji-about">Retunes the notes you hold as you play, so chords ring pure in whichever tuning you use.</p>
  <section><h4>Ratios</h4>
   {connected?<><label className="arp-field"><span>Pure intervals for {state.tuning||'this tuning'}</span><select value={state.ratios} disabled={disabled} onChange={e=>onEdit({ratios:Number(e.target.value)})}>
     <optgroup label="Prime limits">{ratioLimits.map(limit=><option key={limit} value={limit}>{ratioName(limit,[])}</option>)}</optgroup>
     {state.tables.length>0&&<optgroup label="This tuning’s tables">{state.tables.map((name,i)=><option key={i} value={ratioTable+i}>{name}</option>)}</optgroup>}</select>
    <small>Kept for this tuning, with every sound. Add tables of your own under Dynamic JI in the tuning editor.</small></label></>
   :<p className="panel-note">Ratios belong to the tuning on your HexBoard. Connect it to choose them.</p>}
  </section>
  <section><h4>How notes move</h4>
   <div className="arp-step-switch ji-source" role="group" aria-label="Whose settings">{[['From sound','Each sound brings its own, saved with it.'],['Mine','Yours, with every sound.']].map(([name,hint],i)=><button type="button" key={name} title={hint} aria-pressed={state.own===!!i} disabled={disabled||!connected} onClick={()=>onEdit({own:!!i})}>{name}</button>)}
    <small>{state.own?'Yours, with every sound. The sound’s own settings are left alone.':'This sound’s settings. Save the sound to keep changes.'}</small></div>
   <div className="arp-fields ji-fields">{choose('Movement','movement',jiMovements,movementHints)}{choose('Drift','drift',jiDrifts,driftHints)}{choose('Leader','leader',jiLeaders,leaderHints)}</div>
   <label className="arp-check"><input type="checkbox" checked={ji.shareComma} disabled={disabled} onChange={e=>change({shareComma:e.target.checked})}/><span><strong>Share comma</strong><small>{ji.shareComma?'A chord that cannot be wholly pure, such as C6/9, spreads the error over all its notes.':'A chord that cannot be wholly pure, such as C6/9, keeps one sour fourth or fifth and the rest pure.'}</small></span></label>
   <div className="arp-range-grid"><div><label>Retune <output>{ji.glideMs===null?`Auto${connected?` · ${state.autoGlideMs} ms`:''}`:`${ji.glideMs} ms`}</output><input aria-label="Retune" type="range" min={0} max={1000} step={10} value={ji.glideMs??state.autoGlideMs} disabled={disabled||ji.glideMs===null} onChange={e=>change({glideMs:Number(e.target.value)})}/></label>
     <label className="ji-auto"><input type="checkbox" checked={ji.glideMs===null} disabled={disabled} onChange={e=>change({glideMs:e.target.checked?null:state.autoGlideMs})}/><small>Follow the sound’s attack</small></label></div>
    <label>Purity <output>{ji.purity}%</output><input aria-label="Purity" type="range" min={0} max={100} value={ji.purity} disabled={disabled} onChange={e=>change({purity:Number(e.target.value)})}/><small>0% keeps the tuning’s own pitches. 100% is fully pure.</small></label></div>
  </section>
  <section><h4>Move it while you play</h4>
   <table className="ji-routes"><thead><tr><th scope="col">Source</th><th scope="col">Purity</th><th scope="col">Retune</th></tr></thead><tbody>{jiSourceNames.map((name,source)=><tr key={name}><th scope="row">{name}</th>{route('purityRoutes',source)}{route('glideRoutes',source)}</tr>)}</tbody></table>
   <p className="panel-note">A source at its full reach adds this share of the whole range, or takes it away at a minus.</p>
  </section>
  <footer className="ji-footer"><small>{!connected?'Connect HexBoard to hear it.':state.own||!state.changes?'':`${state.changes} change${state.changes>1?'s':''} since this sound was saved`}</small>
   {connected&&!state.own&&<button type="button" disabled={disabled||!state.changes} onClick={()=>onEdit({undo:true})}>Undo changes</button>}
   {connected&&<button type="button" disabled={disabled} onClick={()=>onEdit(state.own?{sound:state.mine}:{mine:state.sound})}>{state.own?'Copy to the sound':'Copy to mine'}</button>}
   <button type="button" onClick={onClose}>Done</button></footer>
 </SynthPopover>;
}
