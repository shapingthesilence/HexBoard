import {springRowDefaults} from './modSpring.ts';
import {fxSourceCount,roomFxSchema,eqDefaults4,eqShelfQ,fxBypassed,fxBypassPatch,fxDelay,fxDelayRow2,delayKnob,delayPingPongKnob,delayPingPongWord,delayPingPongTurn,delayPingPongText,delayPingPongWhole,delaySkewStep,delaySkewStepWord,delayDefaults,delayDefaults2,delaySyncSeconds,delayTimeWord,delayDivision,delayDivisionWord,fxStoredValue,fxTargetIds,type FxRack as FxRackType} from './schema.ts';
import {EqEditor} from './EqEditor.tsx';
import {describe,it,expect} from 'vitest';import {renderToStaticMarkup} from 'react-dom/server';
import {ModSourceEditor} from './ModSourceEditor.tsx';
import {fxPressureCell,pressureSmoothingMs,pressureSmoothingPatch,defaultFx,validateFx,fxRow,fxSharedRow,fxShared,fxInputUnity,sharedFx,fxNeutral,effectDescription,roomDecaySeconds,roomScale,initialPreset,physicalPresetFromUnknown,eqBell,eqDefaults,crusherDefaults,eqDefaults2,eqDefaults3,filterQ,fxFilterDefaultResonance,fxOutputCell,gainWord,gainText,fxCrusher} from './schema.ts';
import {eqBands,eqResponseDb} from './eqResponse.ts';import {filterResponse} from './FilterResponse.tsx';
import {removeFx,moveFx,fxRoutePatch,fxRouteDepth} from './fxRouting.ts';import {physicalCost,dspSourceContribution} from './dspBudget.ts';import {idleControl,routePatch} from './physicalRoutes.ts';
import {FxRackEditor} from './FxRackEditor.tsx';import {decodeFx,packWords16,unpackWords16,fxWriteFrameBytes} from './client.ts';import {encodeU21} from '../../protocol/index.ts';
/** A rack's routes as they were stored with five sources a target (before Mod Spring). */
const narrow=(routes:number[],targets:number,width=5)=>Array.from({length:targets},(_,t)=>routes.slice(t*fxSourceCount,t*fxSourceCount+width)).flat();
describe('FX filter and global routing',()=>{
 it('moves one effect to a slot among the others, clamped to the chain',()=>{const order=[1,2,3,4];expect(moveFx(order,1,2)).toEqual([2,3,1,4]);expect(moveFx(order,4,0)).toEqual([4,1,2,3]);expect(moveFx(order,2,1)).toEqual(order);expect(moveFx(order,3,9)).toEqual([1,2,4,3]);expect(moveFx(order,3,-1)).toEqual([3,1,2,4]);});
 it('upgrades six-row, 70-route racks with a default ensemble and keeps their routes',()=>{const f=fxRoutePatch(defaultFx(),20,8,-4000);const old={...f,values:f.values.slice(0,6).map((row,i)=>i===1?[row[0],16413,row[2],row[3]]:i===5?[65535,0,65535,0]:row),routes:narrow(f.routes!,14)};expect(validateFx(old)).toEqual(f);});
 it('keeps an older rack sounding the same: decay time, a room that followed it, and unity input',()=>{
  const f=defaultFx(),old=(decayWord:number)=>validateFx({...f,values:f.values.slice(0,7).map((row,i)=>i===1?[row[0],decayWord,row[2],row[3]]:row)});
  // The linear knob's 0.6 s: the same time on the new knob, in the 60% room it used to imply.
  const short=old(3361);expect(roomDecaySeconds(short.values[1][1])).toBeCloseTo(.6,2);expect(roomScale(short.values[fxSharedRow][fxShared.roomSize])).toBeCloseTo(.6,2);
  const long=old(65535);expect(roomDecaySeconds(long.values[1][1])).toBeCloseTo(8,1);expect(long.values[fxSharedRow]).toEqual([fxInputUnity,65535,0,0]);
  expect(old(0).values[fxSharedRow][fxShared.roomSize]).toBe(Math.round(65535*.1/.9));expect(short.values[7]).toEqual(eqDefaults());
  // A current rack is left exactly as it is.
  expect(validateFx(short)).toEqual(short);
 });
 it('brings a schema 19 rack forward: the same resonance and mid frequency, new rows at their defaults, routes kept',()=>{
  const f=fxRoutePatch(defaultFx(),20,8,-4000);
  const old={...f,order:[5,7],values:f.values.slice(0,9).map((row,i)=>i===5?[40000,32768,65535,0]:i===7?[40000,20000,32768,50000]:row),routes:narrow(f.routes!,16)};
  const next=validateFx(old);
  // Linear half scale was Q 4.25; the mid knob's centre was 1.265 kHz.
  expect(filterQ(next.values[5][1])).toBeCloseTo(4.25,2);expect(eqBell.value(next.values[7][2])).toBeCloseTo(200*2**(5.321928/2),0);
  expect([next.values[7][0],next.values[7][1],next.values[7][3]]).toEqual([40000,20000,50000]);
  expect(next.values.slice(9)).toEqual([crusherDefaults(),eqDefaults2(),eqDefaults3(),eqDefaults4(),springRowDefaults(),delayDefaults(),delayDefaults2()]);expect(next.routes).toEqual(f.routes);
  expect(filterQ(fxFilterDefaultResonance)).toBeCloseTo(.5,3);expect(filterQ(0)).toBeCloseTo(.3,5);expect(filterQ(65535)).toBeCloseTo(8,3);
 });
 it('draws the EQ as the board plays it: flat at defaults, shelves and bells where they are set',()=>{
  const f=defaultFx(),flat=eqBands(f.values);for(const hz of [30,200,1000,5000,15000])expect(eqResponseDb(flat,hz)).toBeCloseTo(0,2);
  expect(flat.bell1Hz).toBeCloseTo(500,0);expect(flat.bell2Hz).toBeCloseTo(1500,0);expect(flat.lowHz).toBeCloseTo(200,0);expect(flat.highHz).toBeCloseTo(4000,0);expect(flat.bell1Q).toBeCloseTo(.9,2);
  const boosted={...flat,lowDb:6,bell1Db:9,bell1Hz:1000,bell1Q:2,highDb:-6};
  expect(eqResponseDb(boosted,25)).toBeGreaterThan(5);expect(eqResponseDb(boosted,1000)).toBeGreaterThan(8.5);expect(eqResponseDb(boosted,16000)).toBeLessThan(-3);expect(eqResponseDb(boosted,16000)).toBeGreaterThan(-6);
  // A narrower bell reaches less far from its centre.
  expect(eqResponseDb({...boosted,bell1Q:6},1500)).toBeLessThan(eqResponseDb(boosted,1500));
 });
 it('mirrors a filter bell: a cut is as wide as the same boost',()=>{
  const cutoff=.5,resonance=.4,at=(gain:number,octaves:number)=>20*Math.log10(filterResponse(cutoff,resonance,1,4,20*2**(9.813781*cutoff)*2**octaves,gain));
  for(const octaves of [0,.25,.5,1])expect(at(.25,octaves)).toBeCloseTo(-at(4,octaves),4);
 });
 it('describes the rack values the way the board maps them',()=>{
  expect(effectDescription(sharedFx,fxShared.inputGain,0)).toBe('−∞ dB');expect(effectDescription(sharedFx,fxShared.inputGain,fxInputUnity)).toBe('0.0 dB');expect(effectDescription(sharedFx,fxShared.inputGain,65535)).toBe('+12.0 dB');
  expect(effectDescription(2,1,0)).toBe('50 ms');expect(effectDescription(2,1,65535)).toBe('8.0 s');expect(effectDescription(sharedFx,fxShared.roomSize,0)).toBe('10%');expect(effectDescription(sharedFx,fxShared.roomSize,65535)).toBe('100%');
  expect(effectDescription(fxCrusher,0,crusherDefaults()[0])).toBe('8.0 bits');expect(effectDescription(fxCrusher,0,65535)).toBe('16.0 bits');expect(effectDescription(fxCrusher,1,0)).toBe('500 Hz');expect(effectDescription(fxCrusher,1,crusherDefaults()[1])).toBe('11.0 kHz');expect(effectDescription(fxCrusher,2,65535)).toBe('100%');
  expect(effectDescription(5,1,fxFilterDefaultResonance)).toBe('Q 0.50');expect(effectDescription(5,1,0)).toBe('Q 0.30');
  expect(gainText(gainWord(-6))).toBe('−6.0 dB');expect(gainWord(0)).toBe(fxInputUnity);expect(gainWord(-Infinity)).toBe(0);expect(gainText(65535)).toBe('+12.0 dB');
  expect(fxNeutral(sharedFx,fxShared.inputGain)).toBe(fxInputUnity);expect(fxNeutral(fxCrusher,2)).toBe(65535);expect(fxRow(7)).toBe(7);expect(fxRow(fxCrusher)).toBe(9);expect(fxRow(sharedFx)).toBe(fxSharedRow);
 });
 it('puts input gain above the rack card and output gain below it, both compact, with Room size on the reverb and the EQ as a picture',()=>{
  const html=renderToStaticMarkup(<FxRackEditor rack={{...defaultFx(),order:[2,7]}} onChange={()=>{}}/>);
  for(const label of ['aria-label="Input gain"','Room size','class="eq-plot"','Edit bands…','aria-label="Low shelf gain"','aria-label="Bell 2 gain"','aria-label="Output gain"'])expect(html).toContain(label);
  const card=html.indexOf('aria-label="Effect rack"'),cardEnd=html.indexOf('</aside>');
  expect(html.indexOf('aria-label="Input gain"')).toBeLessThan(card);expect(html.indexOf('aria-label="Output gain"')).toBeGreaterThan(cardEnd);
  // No explanation text beside either gain.
  expect(html.match(/<section class="fx-gain[^>]*>.*?<\/section>/g)!.join('')).not.toContain('<small>');expect(html).toContain('>0.0 dB<');
 });
 it('offers input gain to the rack sources and keeps output gain a plain value',()=>{
  const routed=fxRoutePatch(defaultFx(),32,8,30000);expect(fxRouteDepth(routed,32,8)).toBe(30000);expect(validateFx(routed)).toEqual(routed);
  expect(fxRoutePatch(defaultFx(),fxOutputCell[0]*4+fxOutputCell[1],8,30000)).toEqual(defaultFx());
  const html=renderToStaticMarkup(<FxRackEditor rack={routed} onChange={()=>{}} targeting={{tool:'modulate',source:8,values:[],finish:()=>{}}}/>);
  expect(html).toContain('aria-label="Expression to Input gain"');expect(html).toContain('title="Output gain is not a modulation target"');
 });
 it('keeps Pressure\u2019s smoothing in the rack, quickest in every sound without it',()=>{
  expect(defaultFx().values[fxPressureCell[0]][fxPressureCell[1]]).toBe(0);expect(pressureSmoothingMs(0)).toBe(8);expect(pressureSmoothingMs(65535)).toBeCloseTo(800,0);
  const smooth=pressureSmoothingPatch(defaultFx(),40000);expect(validateFx(smooth)).toEqual(smooth);expect(smooth.values[11].slice(0,3)).toEqual(eqDefaults3().slice(0,3));
  const html=renderToStaticMarkup(<ModSourceEditor source={1} settings={[]} disabled={false} onChange={()=>{}} onClose={()=>{}} onAssign={()=>{}} renderControl={()=>null} pressure={{smoothing:0,onChange:()=>{}}}/>);
  expect(html).toContain('Quick</output>');expect(html).toContain('type="range"');
 });
 it('adds the Delay with its four knobs, a Sync switch and its Ping-pong knob; with Sync on, Time picks a note length',()=>{
  const f:FxRackType={...defaultFx(),order:[9]},html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}}/>);
  for(const label of ['Delay','Time','Feedback','Mix','Tone','300 ms','38%','25%','Flat','role="switch" aria-checked="false" aria-label="Delay sync"','aria-label="Delay ping-pong"','Ping-pong'])expect(html).toContain(label);
  expect(html).not.toContain('Dotted 1/8');expect(html).not.toContain('type="checkbox"');
  // Ping-pong, Offset and Skew are centred knobs on the card: off and the same until turned. There is no Mode.
  expect(html).not.toContain('Mode');
  for(const label of ['Offset','Skew','aria-label="Delay offset"','aria-label="Delay skew"','>Off<','>Same<'])expect(html).toContain(label);
  expect(html).not.toContain('More');
  // Left of centre the repeats start on the left, right of centre on the right, and the readout says how far they swing.
  const bouncing=(word:number,amount=true)=>renderToStaticMarkup(<FxRackEditor pingPongAmount={amount} rack={{...f,values:f.values.map((row,i)=>i===fxDelayRow2?[0,word,0,0]:row)}} onChange={()=>{}}/>);
  expect(bouncing(delayPingPongWord(16384))).toContain('L 50%');expect(bouncing(delayPingPongWord(49152))).toContain('R 50%');
  // The three modes up to firmware 1.0.10 are the middle and the two ends, and no other turn stores their words.
  expect(bouncing(1)).toContain('L 100%');expect(bouncing(2)).toContain('R 100%');expect([0,1,2].map(delayPingPongTurn)).toEqual([0,-1,1]);
  expect([0,65535,32768,32769,32770].map(delayPingPongWord)).toEqual([1,2,0,0,0]);
  for(const knob of [0,1,2,9000,32767,32768,32771,50000,65534,65535])expect(delayPingPongKnob(delayPingPongWord(knob))).toBe(knob);
  expect(delayPingPongText(delayPingPongWord(32767))).toBe('L 1%');
  // A board on that firmware takes the nearest of the three, or on 1.0.8 of the two it has.
  expect([0,10000,20000,32768,45000,52000,65535].map(knob=>delayPingPongWhole(delayPingPongWord(knob)))).toEqual([1,1,0,0,0,2,2]);
  expect(delayPingPongWhole(2,false)).toBe(0);expect(delayPingPongWhole(1,false)).toBe(1);
  expect(bouncing(0,false)).toContain('Update Advanced firmware to set it part of the way');expect(html).not.toContain('part of the way');
  // Right of centre the right side is late, left of centre the left. Stored about the middle, so zero is none.
  const sided=(offset:number,skew:number,sync=0)=>renderToStaticMarkup(<FxRackEditor rack={{...f,values:f.values.map((row,i)=>i===fxDelayRow2?[sync,0,delayKnob(offset),delayKnob(skew)]:row)}} onChange={()=>{}}/>);
  expect(delayKnob(32768)).toBe(0);expect(delayKnob(0)).toBe(32768);
  expect(sided(32768+13107,32768)).toContain('R 12.0 ms');expect(sided(32768-13107,32768)).toContain('L 12.0 ms');expect(sided(65535,32768)).toContain('R 30.0 ms');expect(sided(0,32768)).toContain('L 30.0 ms');
  // Skew, free: the longer side and its time (Time is 300 ms; a fifth of the way is 4% longer). Fully turned, twice as long.
  expect(sided(32768,32768+6553)).toContain('R 312 ms');expect(sided(32768,32768-6553)).toContain('L 312 ms');expect(sided(32768,65535)).toContain('R 600 ms');
  // Skew, synced: Time is a dotted eighth, and each step is the next note length for that side.
  expect(sided(32768,32768,1)).toContain('>Same<');
  for(const [step,text] of [[0,'L Dotted 1/4'],[1,'L 1/2 triplet'],[2,'L 1/4'],[4,'R 1/4'],[5,'R 1/2 triplet'],[6,'R Dotted 1/4']] as const)expect(sided(32768,delayKnob(delaySkewStepWord(step)),1)).toContain(text);
  expect(delaySkewStepWord(3)).toBe(0);for(let step=0;step<7;step++)expect(delaySkewStep(delaySkewStepWord(step))).toBe(step);
  // On a board with firmware 1.0.8 Offset and Skew wait for the update.
  const old=renderToStaticMarkup(<FxRackEditor rack={f} delaySides={false} onChange={()=>{}}/>);
  expect(old).toContain('Update Advanced firmware for Offset and Skew');
  // Time and the Sync switch share the first row; Feedback, Mix and Tone the next.
  {const row=html.slice(html.indexOf('fx-delay-time')),next=row.indexOf('class="fx-controls"');expect(row.indexOf('Delay sync')).toBeGreaterThan(0);expect(row.indexOf('Delay sync')).toBeLessThan(next);expect(row.indexOf('<strong>Feedback</strong>')).toBeGreaterThan(next);expect(row.indexOf('<strong>Tone</strong>')).toBeGreaterThan(row.indexOf('<strong>Mix</strong>'));}
  // The same Time word reads as a note length once Sync is on: 300 ms sits in the dotted eighth's share.
  const synced={...f,values:f.values.map((row,i)=>i===fxDelayRow2?[1,1,0,0]:row)},held=renderToStaticMarkup(<FxRackEditor rack={synced} onChange={()=>{}}/>);
  expect(held).not.toContain('300 ms');expect(held).toContain('Dotted 1/8');expect(held).toContain('Time');expect(held).toContain('role="switch" aria-checked="true" aria-label="Delay sync"');
  // Its four knobs are modulation targets, last in the rack's list: a source on Time is a rack route like any other.
  expect(fxTargetIds.slice(-4)).toEqual([56,57,58,59]);expect(fxRouteDepth(fxRoutePatch(f,59,4,-3000),59,4)).toBe(-3000);expect(fxRouteDepth(fxRoutePatch(f,56,8,12000),56,8)).toBe(12000);expect(removeFx(fxRoutePatch(f,57,3,-9000),9).routes!.some(Boolean)).toBe(false);
  // A rack saved with the twenty earlier targets keeps its routes in place and gains the Delay's unrouted.
  {const earlier=fxRoutePatch({...defaultFx(),order:[5]},20,6,7000),old={...earlier,routes:earlier.routes!.slice(0,140)},next=validateFx(old);expect(next.routes).toHaveLength(168);expect(fxRouteDepth(next,20,6)).toBe(7000);expect(next.routes!.slice(140).some(Boolean)).toBe(false);}expect(validateFx(synced).values[fxDelayRow2]).toEqual([1,1,0,0]);
  expect(effectDescription(fxDelay,0,delayDefaults()[0],synced)).toBe('Dotted 1/8');expect(effectDescription(fxDelay,0,delayDefaults()[0],f)).toBe('300 ms');
  // The knob's travel is shared equally among the thirteen lengths, and a turn lands on the middle of one.
  expect(delayDivision(0)).toBe(1);expect(delayDivision(65535)).toBe(13);
  for(let d=1;d<=13;++d)expect(delayDivision(delayDivisionWord(d))).toBe(d);
  expect(fxStoredValue(fxDelay,0,40000,synced)).toBe(delayDivisionWord(8));expect(fxStoredValue(fxDelay,0,40000,f)).toBe(40000);expect(fxStoredValue(fxDelay,1,40000,synced)).toBe(40000);
  expect(effectDescription(fxDelay,0,delayDivisionWord(9),synced)).toBe('1/4');expect(effectDescription(fxDelay,0,65535,synced)).toBe('1 bar');
  // A rack saved before the Delay gains its two rows; a Sync that is neither off nor on is refused.
  expect(validateFx({...f,order:[2],values:f.values.slice(0,14)}).values.slice(14)).toEqual([delayDefaults(),delayDefaults2()]);
  expect(()=>validateFx({...f,values:f.values.map((row,i)=>i===fxDelayRow2?[2,0,0,0]:row)})).toThrow(/delay/);
  // Ping-pong, Offset and Skew take any word.
  for(const row of [[0,2,0,0],[0,49152,0,0],[1,2,65535,4],[0,0,30000,65535]])expect(validateFx({...f,values:f.values.map((r,i)=>i===fxDelayRow2?row:r)}).values[fxDelayRow2]).toEqual(row);
  expect(fxRow(fxDelay)).toBe(14);expect(effectDescription(fxDelay,0,0)).toBe('10 ms');expect(effectDescription(fxDelay,0,65535)).toBe('3.00 s');expect(effectDescription(fxDelay,1,65535)).toBe('97%');
  expect(effectDescription(fxDelay,3,0)).toBe('Dark · 500 Hz');expect(effectDescription(fxDelay,3,65535)).toBe('Thin · 2.00 kHz');expect(delayTimeWord(.3)).toBe(delayDefaults()[0]);
  // A quarter note at 120 BPM is half a second; a bar at 40 BPM halves to fit three seconds.
  expect(delaySyncSeconds(9,120)).toBe(.5);expect(delaySyncSeconds(8,90)).toBe(.5);expect(delaySyncSeconds(13,40)).toBe(3);expect(delaySyncSeconds(13,240)).toBe(1);
 });
 it('adds the Bitcrusher with its three knobs and clears its routes when it leaves',()=>{
  const f=fxRoutePatch({...defaultFx(),order:[8,2]},36,7,20000),html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}}/>);
  for(const label of ['Bitcrusher','Bit depth','Sample rate','8.0 bits','11.0 kHz'])expect(html).toContain(label);
  const next=removeFx(f,8);expect(next.order).toEqual([2]);expect(fxRouteDepth(next,36,7)).toBe(0);
  expect(physicalCost({...physicalPresetFromUnknown(initialPreset),effects:{...defaultFx(),order:[8]}}).us-physicalCost({...physicalPresetFromUnknown(initialPreset),effects:defaultFx()}).us).toBe(60);
 });
 it('places Ensemble voices beside its Mix, Width and Rate controls',()=>{const html=renderToStaticMarkup(<FxRackEditor rack={{...defaultFx(),order:[6]}} onChange={()=>{}}/>);for(const label of ['Mix','Width','Rate'])expect(html).toContain(`<strong>${label}</strong>`);expect(html).toContain('aria-label="Ensemble voices"');expect(html).toContain('×1.00');});
 it('upgrades five-row sounds with a bypass-neutral filter and no routes',()=>{const f=defaultFx();expect(validateFx({...f,values:f.values.slice(0,5).map((row,i)=>i===1?[row[0],16413,row[2],row[3]]:row),routes:undefined})).toEqual(f);expect(fxRow(5)).toBe(5);expect(()=>validateFx({...f,values:f.values.map((r,i)=>i===5?[...r.slice(0,3),3]:r)})).toThrow();});
 it('keeps signed source depths independent across five sources on one target',()=>{let f=fxRoutePatch(defaultFx(),20,8,-32000);f=fxRoutePatch(f,20,3,20000);expect(fxRouteDepth(f,20,8)).toBe(-32000);expect(f.routes!.filter(Boolean).length).toBe(2);for(const s of [4,6,7])f=fxRoutePatch(f,20,s,1);expect(validateFx(f)).toEqual(f);expect(fxRoutePatch(f,23,8,1)).toBe(f);expect(fxRoutePatch(f,20,1,1)).toBe(f);});
 it('charges shared routes once, includes them in DSP admission and source hover',()=>{let p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);p.effects={...p.effects,order:[5]};const base=physicalCost(p);p={...p,effects:fxRoutePatch(p.effects,20,8,1234)};expect(physicalCost(p).us-base.us).toBe(3);expect(dspSourceContribution(p,8)).toBe(3);for(let i=0;i<32;++i)p=routePatch(p,i,1,1);const played=Array.from({length:32},(_,i)=>i).filter(i=>!idleControl(p,i)).length;expect(played).toBe(18);expect(physicalCost(p).connections).toBe(played+1);expect(physicalCost(p).fits).toBe(true);});
 it('returns removed FX routing capacity without changing other cards',()=>{const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5,2]},20,8,30000),4,3,10000);const next=removeFx(f,5);expect(next.order).toEqual([2]);expect(fxRouteDepth(next,20,8)).toBe(0);expect(fxRouteDepth(next,4,3)).toBe(10000);});
 it('preserves imported graphs with more than 32 voice and FX connections',()=>{let p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);for(const id of [0,1,2,3,4,5,6,9,10,11,12,13,14,15,16,17])for(const source of [0,1])p=routePatch(p,id,source,1);p.effects=fxRoutePatch({...p.effects,order:[5]},20,8,1);expect(physicalPresetFromUnknown(p).effects.routes).toEqual(p.effects.routes);});
 it('round-trips filter, body, steps and all FX routes through the extended wire layout',()=>{const f=fxRoutePatch({...defaultFx(),order:[5,2]},20,8,-65536);const bytes=[roomFxSchema,...f.order,...Array(8-f.order.length).fill(0),...packWords16([...f.values.flat(),...f.steps]),...f.routes!.flatMap(v=>encodeU21(v+65536))];expect(bytes.length).toBe(696);expect(()=>decodeFx([20,...bytes.slice(1)])).toThrow(/Update Advanced firmware/);expect(decodeFx(bytes)).toEqual(f);
  // The values and steps travel sixteen bits to sixteen sevenths of a byte: 80 words in 183 bytes, every byte under 128, any word intact.
  const words=[0,65535,1,32768,43690,21845,12345,54321],packed=packWords16(words);expect(packed).toHaveLength(19);expect(packed.every(b=>b>=0&&b<128)).toBe(true);expect(unpackWords16(packed,words.length)).toEqual(words);
  expect(packWords16([65535])).toEqual([127,127,96]);expect(packWords16([1,0])).toEqual([0,0,32,0,0]);expect(packWords16([...f.values.flat(),...f.steps])).toHaveLength(183);
  // With its frame, a rack write is 707 bytes: within the 750 the board receives whole.
  expect(fxWriteFrameBytes).toBe(707);expect(fxWriteFrameBytes).toBeLessThanOrEqual(750);});
 it.each([
  ['Physical Strings',undefined,{tool:'value',source:-1,values:[],finish:()=>{}}],
  ['Wavetable',undefined,undefined],
 ] as const)('exposes editable FX routes in %s',(_engine,available,targeting)=>{
  const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5]},20,8,40000),20,3,-8000);
  const html=renderToStaticMarkup(<FxRackEditor available={available} rack={f} onChange={()=>{}} targeting={targeting&&{...targeting,values:[]}}/>);
  // Two modulations on one knob: a dot each, and the chip of the one being edited.
  expect(html.match(/class="route-chip"/g)).toHaveLength(1);expect(html.match(/class="route-pick"/g)).toHaveLength(2);
  expect(html).toContain('aria-label="X tilt → Filter Cutoff -12%. Drag or use arrow keys to change, Delete to remove, Enter for options"');
  expect(html).toContain('aria-label="Expression +61%"');expect(html).toContain('aria-label="Modulations on Filter Cutoff"');
 });
 it('a hovered source dims only the knobs it cannot reach',()=>{
  const f=fxRoutePatch({...defaultFx(),order:[5]},20,8,40000);
  const hover=(source:number)=>renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}} targeting={{tool:'value',source:8,values:[],finish:()=>{},highlight:source}}/>);
  const expression=hover(8);expect(expression).toContain('data-source-route="yes"');expect(expression).toContain('data-source-route="no"');
  const velocity=hover(0);expect(velocity).toContain('data-source-route="unavailable"');expect(velocity).not.toContain('data-source-route="no"');
 });
 it('shows the filter modes, source rings and the same targeting affordance',()=>{const f=fxRoutePatch({...defaultFx(),order:[5]},20,8,40000);const html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}} targeting={{tool:'modulate',source:8,values:[],finish:()=>{}}}/>);expect(html).toContain('Filter mode');for(const mode of ['Low-pass','Band-pass','High-pass'])expect(html).toContain(mode);expect(html).toContain('Expression to Filter Cutoff');expect(html).toContain('data-modulatable="true"');expect(html).toContain('data-source="Expression"');});
 it('brings a schema 20 rack forward: every value kept, five sources widened to six, new rows at their defaults',()=>{
  const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[7,8]},36,8,-4000),32,3,9000);
  const old={...f,values:f.values.slice(0,12).map((row,i)=>i===9?[1000,2000,3000,0]:row),routes:narrow(f.routes!,20)};
  const next=validateFx(old);expect(next.routes).toEqual(f.routes);expect(next.routes).toHaveLength(168);expect(next.values[9]).toEqual([1000,2000,3000,0]);
  expect(next.values.slice(12)).toEqual([eqDefaults4(),springRowDefaults(),delayDefaults(),delayDefaults2()]);expect(fxRouteDepth(next,36,8)).toBe(-4000);expect(fxRouteDepth(next,32,3)).toBe(9000);expect(fxRouteDepth(next,36,9)).toBe(0);});
 it('routes LFO 2 as the seventh rack source and brings schema 21 racks forward',()=>{
  const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5]},20,11,-12000),20,9,3000);expect(f.routes![11*fxSourceCount+6]).toBe(-12000);expect(fxRouteDepth(f,20,11)).toBe(-12000);
  expect(f.routes!.filter(Boolean).length).toBe(2);
  const old={...f,routes:narrow(fxRoutePatch(f,20,11,0).routes!,20,6)};expect(old.routes).toHaveLength(120);
  expect(validateFx(old).routes).toEqual(fxRoutePatch(f,20,11,0).routes);
 });
 it('routes Mod Spring as the sixth rack source and counts it',()=>{const f=fxRoutePatch({...defaultFx(),order:[5]},20,9,30000);expect(f.routes![11*fxSourceCount+5]).toBe(30000);expect(fxRouteDepth(f,20,9)).toBe(30000);expect(f.routes!.filter(Boolean).length).toBe(1);expect(validateFx(f).routes).toEqual(f.routes);});
 it('bypasses effects one bit each and shows a switch that reads on or off',()=>{
  let f:FxRackType={...defaultFx(),order:[5,7]};expect(fxBypassed(f,5)).toBe(false);f=fxBypassPatch(f,7,true);expect(fxBypassed(f,7)).toBe(true);expect(fxBypassed(f,5)).toBe(false);expect(f.values[12][2]).toBe(64);
  expect(validateFx(f).values[12][2]).toBe(64);expect(()=>validateFx({...f,values:f.values.map((row,i)=>i===12?[row[0],row[1],512,row[3]]:row)})).toThrow(/bypass/);
  const html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}}/>);
  expect(html).toContain('role="switch" aria-checked="false" aria-label="EQ on"');expect(html).toContain('role="switch" aria-checked="true" aria-label="Filter on"');expect(html).toContain('data-bypassed="true"');
  expect(fxBypassed(fxBypassPatch(f,7,false),7)).toBe(false);});
 it('gives both EQ shelves a Q: flat at any Q, the full gain past the corner, and overshoot above 0.71',()=>{
  const bands=(edit:Partial<ReturnType<typeof eqBands>>={})=>({...eqBands(defaultFx().values),...edit});
  expect(bands().lowQ).toBeCloseTo(.707,2);expect(bands().highQ).toBeCloseTo(.707,2);expect(eqShelfQ.value(0)).toBeCloseTo(.3,5);expect(eqShelfQ.value(65535)).toBeCloseTo(2,3);
  for(const hz of [30,200,1000,4000,15000])expect(Math.abs(eqResponseDb(bands({lowQ:2,highQ:.3}),hz))).toBeLessThan(1e-3);
  const low=bands({lowDb:12,lowHz:200});expect(eqResponseDb(low,20)).toBeCloseTo(12,0);expect(eqResponseDb(low,200)).toBeCloseTo(6,0);expect(Math.abs(eqResponseDb(low,5000))).toBeLessThan(.1);
  const high=bands({highDb:-12,highHz:4000});expect(eqResponseDb(high,18000)).toBeCloseTo(-12,0);expect(Math.abs(eqResponseDb(high,100))).toBeLessThan(.1);
  // A sharp shelf overshoots: a dip beside the boost and more than the set gain just past the corner.
  const sharp=bands({lowDb:12,lowHz:200,lowQ:2});const sweep=Array.from({length:200},(_,i)=>eqResponseDb(sharp,20*1000**(i/199)));expect(Math.max(...sweep)).toBeGreaterThan(15);expect(Math.min(...sweep)).toBeLessThan(-3);
  const html=renderToStaticMarkup(<EqEditor rack={{...defaultFx(),order:[7]}} busy={false} onChange={()=>{}}/>);expect(html).toContain('Low shelf: 200 Hz, 0.0 dB, Q 0.71');});
});
