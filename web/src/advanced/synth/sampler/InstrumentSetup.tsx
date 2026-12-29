import {DragNumber} from "./DragControls.tsx";
import { pagedLimits, residentLimits } from "./limits.mjs";
import {motionActive,motionSettings} from "./motion.mjs";
import {useState} from 'react';
import type {Patch} from './prepare.mjs';
import {resourceSummary} from './playback.mjs';
import {WorkspaceDialog} from './WorkspaceDialog.tsx';
export type SustainDesign='natural'|'tiny';
export function InstrumentSetup({patch,classic,design,cycles,mode,onApply,onClose}:{patch:Patch;classic:boolean;design:SustainDesign;cycles:number;mode:string;onApply:(patch:Patch,design:SustainDesign,cycles:number,mode:string)=>void;onClose:()=>void}) {
 const current=resourceSummary(patch,classic);
 const maximumHeld=classic?8:patch.storage==="resident"?residentLimits.held:pagedLimits.held;
 const [motionPreset,setMotionPreset]=useState("keep");
 const [purpose,setPurpose]=useState(mode==='kit'||mode==='slices'?mode:design==='tiny'?'compact':'natural');
 const [voices,setVoices]=useState(current.voices),[tails,setTails]=useState(current.tails),[room]=useState(current.room),[loop,setLoop]=useState(design),[count,setCount]=useState(cycles),[mono,setMono]=useState(false);
 const apply=()=>{const assets=mono?patch.assets.map(a=>a.channels.length===1?a:{...a,channels:[Float32Array.from(a.channels[0],(x,i)=>(x+a.channels[1][i])*.5)]}):patch.assets;const motion=motionPreset==="keep"?patch.motion:motionSettings(motionPreset==="off"?{}:motionPreset==="expressive"?{vibratoDepth:35,source:2,vibratoFade:300}:{vibratoDepth:25,vibratoDelay:150,vibratoFade:400,source:1,attack:400});onApply({...patch,assets,motion,zones:motionPreset==="keep"?patch.zones:patch.zones?.map(z=>({...z,motion})),playback:classic?undefined:{voices,tails},settings:{...patch.settings,space:classic?(patch.settings?.space??0):room?(patch.settings?.space||.18):0}},loop,count,purpose==='kit'||purpose==='slices'?purpose:'instrument');onClose();};
 return <WorkspaceDialog title="Sound setup" onClose={onClose}>
 <p className="panel-note">What kind of sound this is, and how many notes it holds. Every choice can be changed later; your recordings and loops are kept.</p>
 <div className="sampler-setup-grid">
 <label>Kind of sound<select aria-label="Kind of sound" value={purpose} onChange={e=>{const value=e.target.value;setPurpose(value);setLoop(value==='compact'?'tiny':'natural');}}><option value="natural">Instrument · notes across the keys</option><option value="compact">Compact tonal sound</option><option value="texture">Evolving texture</option>{!classic&&<><option value="kit">Drum kit · one recording a key</option><option value="slices">Slices · one recording cut across keys</option></>}</select><small>Sets how recordings are laid out on the keys. Tuning, envelopes and loops stay as they are.</small></label>
 <label>Sustain character<select aria-label="Sustain character" value={loop} onChange={e=>setLoop(e.target.value as SustainDesign)}><option value="natural">Natural · retain movement</option><option value="tiny">Compact · stable tonal loop</option></select><small>{loop==='tiny'?'Good for organs and game sounds. Find a 2–8-cycle loop in Sample; the source stays intact.':'Good for acoustic instruments and textures. Keep natural endings or suggest a longer loop in Sample.'}</small></label>
 {loop==='tiny'&&<label>Loop cycles<select aria-label="Setup loop cycles" value={count} onChange={e=>setCount(+e.target.value)}>{[2,4,8].map(n=><option key={n} value={n}>{n} cycles</option>)}</select></label>}
 <label>Held voices{classic?<input aria-label="Held voices" type="number" value={voices} disabled/>:<DragNumber label="Held voices" min={1} max={maximumHeld} value={voices} onChange={v=>setVoices(Math.max(1,Math.min(maximumHeld,Math.round(v)||1)))}/>}<small>{classic?'Classic uses its eight-voice profile.':current.stereo&&!mono?'How many notes can sound at once. Eight is the usual start for stereo; effects can lower it.':'How many notes can sound at once. Sixteen is the usual start; effects can lower it.'}</small>{!classic&&current.stereo&&!mono&&(voices>8||tails>2)&&<button onClick={()=>{setVoices(8);setTails(2);}}>Use the stereo start · 8 + 2</button>}</label>
 {!classic&&<label>Release tails<select aria-label="Release tails" value={tails} onChange={e=>setTails(+e.target.value)}>{[0,1,2,3,4].map(n=><option key={n} value={n}>{n===1?'1 tail':`${n} tails`}</option>)}</select><small>Released notes that may go on ringing while new ones start. With fewer, old releases are cut short sooner.</small></label>}
 <label>Motion starting point<select aria-label="Setup motion" value={motionPreset} onChange={e=>setMotionPreset(e.target.value)}><option value="keep">Keep authored motion</option><option value="off">Off</option><option value="gentle">Gentle delayed vibrato</option><option value="expressive">Pressure vibrato</option></select><small>{classic?'Shared audition supports motion; Classic device export reports its omission.':'Changes motion for every region when applied. Fine-tune the selected region in Sound → Motion.'}</small></label>
 <label>Recording channels<select aria-label="Recording channels" value={mono?'mono':'source'} onChange={e=>setMono(e.target.value==='mono')}><option value="source">Keep source channels</option><option value="mono">Mix to mono</option></select><small>{classic?'Classic export fits recordings to mono sample RAM.':'Stereo recordings take twice the room of mono, so fewer notes fit at once.'}</small></label>
 </div>
 <footer className="sampler-setup-footer"><span>{classic?'8 voices':`${voices} held voices + ${tails} release tails`}</span><button className="primary" onClick={apply}>Use these settings</button></footer>
 </WorkspaceDialog>;
}
export function InstrumentResources({patch,classic,onSetup,disabled=false}:{patch:Patch;classic:boolean;onSetup:()=>void;disabled?:boolean}) {
 const r=resourceSummary(patch,classic),motion=motionActive(motionSettings(patch.motion))||patch.zones?.some(z=>motionActive(motionSettings(z.motion)));
 const summary=[`${r.voices} voices`,!r.stereo||classic?'Mono':'Stereo',r.room&&'Room',motion&&'Motion'].filter(Boolean).join(' · ');
 return <button className="sampler-setup-button" disabled={disabled} onClick={onSetup} aria-label={`Sound setup: ${summary}`}>Setup<small>{summary}</small></button>;
}
