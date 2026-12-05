import {describe,it,expect} from 'vitest';import {renderToStaticMarkup} from 'react-dom/server';
import {defaultFx,validateFx,fxRow,fxSharedRow,fxShared,fxInputUnity,sharedFx,fxNeutral,effectDescription,roomDecaySeconds,roomScale,initialPreset,physicalPresetFromUnknown} from './schema.ts';
import {removeFx,moveFx,fxRoutePatch,fxRouteDepth,fxRoutingUsage} from './fxRouting.ts';import {dspUsage,dspSourceContribution,routePatch} from './dspBudget.ts';
import {initialClassic,classicFromUnknown,classicEffects} from './classicSchema.ts';
import {FxRackEditor} from './FxRackEditor.tsx';import {decodeFx} from './client.ts';import {encodeU21} from '../../protocol/index.ts';
describe('FX filter and global routing',()=>{
 it('moves one effect to a slot among the others, clamped to the chain',()=>{const order=[1,2,3,4];expect(moveFx(order,1,2)).toEqual([2,3,1,4]);expect(moveFx(order,4,0)).toEqual([4,1,2,3]);expect(moveFx(order,2,1)).toEqual(order);expect(moveFx(order,3,9)).toEqual([1,2,4,3]);expect(moveFx(order,3,-1)).toEqual([3,1,2,4]);});
 it('upgrades six-row, 70-route racks with a default ensemble and keeps their routes',()=>{const f=fxRoutePatch(defaultFx(),20,8,-4000);const old={...f,values:f.values.slice(0,6).map((row,i)=>i===1?[row[0],16413,row[2],row[3]]:row),routes:f.routes!.slice(0,70)};expect(validateFx(old)).toEqual(f);});
 it('keeps an older rack sounding the same: decay time, a room that followed it, and unity input',()=>{
  const f=defaultFx(),old=(decayWord:number)=>validateFx({...f,values:f.values.slice(0,7).map((row,i)=>i===1?[row[0],decayWord,row[2],row[3]]:row)});
  // The linear knob's 0.6 s: the same time on the new knob, in the 60% room it used to imply.
  const short=old(3361);expect(roomDecaySeconds(short.values[1][1])).toBeCloseTo(.6,2);expect(roomScale(short.values[fxSharedRow][fxShared.roomSize])).toBeCloseTo(.6,2);
  const long=old(65535);expect(roomDecaySeconds(long.values[1][1])).toBeCloseTo(8,1);expect(long.values[fxSharedRow]).toEqual([fxInputUnity,65535,0,0]);
  expect(old(0).values[fxSharedRow][fxShared.roomSize]).toBe(Math.round(65535*.1/.9));expect(short.values[7]).toEqual([32768,32768,32768,32768]);
  // A current rack is left exactly as it is.
  expect(validateFx(short)).toEqual(short);
 });
 it('describes the rack values the way the board maps them',()=>{
  expect(effectDescription(sharedFx,fxShared.inputGain,0)).toBe('−∞ dB');expect(effectDescription(sharedFx,fxShared.inputGain,fxInputUnity)).toBe('0.0 dB');expect(effectDescription(sharedFx,fxShared.inputGain,65535)).toBe('+12.0 dB');
  expect(effectDescription(2,1,0)).toBe('50 ms');expect(effectDescription(2,1,65535)).toBe('8.0 s');expect(effectDescription(sharedFx,fxShared.roomSize,0)).toBe('10%');expect(effectDescription(sharedFx,fxShared.roomSize,65535)).toBe('100%');
  expect(effectDescription(7,0,32768)).toBe('0.0 dB');expect(effectDescription(7,3,65535)).toBe('+12.0 dB');expect(effectDescription(7,1,0)).toBe('−12.0 dB');expect(effectDescription(7,2,0)).toBe('200 Hz');expect(effectDescription(7,2,65535)).toBe('8.00 kHz');
  expect(fxNeutral(sharedFx,fxShared.inputGain)).toBe(fxInputUnity);expect(fxNeutral(7,0)).toBe(32768);expect(fxRow(7)).toBe(7);expect(fxRow(sharedFx)).toBe(fxSharedRow);
 });
 it('shows the input gain above the chain, Room size on the reverb, the EQ, and an output section when the engine supplies one',()=>{
  const html=renderToStaticMarkup(<FxRackEditor rack={{...defaultFx(),order:[2,7]}} onChange={()=>{}} output={<span>Engine level</span>}/>);
  for(const label of ['aria-label="Input gain"','Room size','Low','Mid freq','High','aria-label="Output level"','Engine level','Limiter → Out'])expect(html).toContain(label);
  expect(html.indexOf('Input gain')).toBeLessThan(html.indexOf('Reverb'));expect(html.indexOf('Engine level')).toBeGreaterThan(html.indexOf('Mid freq'));
  expect(renderToStaticMarkup(<FxRackEditor rack={defaultFx()} onChange={()=>{}}/>)).not.toContain('Output level');
 });
 it('places Ensemble voices beside its Mix, Width and Rate controls',()=>{const html=renderToStaticMarkup(<FxRackEditor rack={{...defaultFx(),order:[6]}} onChange={()=>{}}/>);for(const label of ['Mix','Width','Rate'])expect(html).toContain(`<strong>${label}</strong>`);expect(html).toContain('aria-label="Ensemble voices"');expect(html).toContain('×1.00');});
 it('upgrades five-row sounds with a bypass-neutral filter and no routes',()=>{const f=defaultFx();expect(validateFx({...f,values:f.values.slice(0,5).map((row,i)=>i===1?[row[0],16413,row[2],row[3]]:row),routes:undefined})).toEqual(f);expect(fxRow(5)).toBe(5);expect(()=>validateFx({...f,values:f.values.map((r,i)=>i===5?[...r.slice(0,3),3]:r)})).toThrow();});
 it('keeps signed source depths independent and bounds targets',()=>{let f=fxRoutePatch(defaultFx(),20,8,-32000);f=fxRoutePatch(f,20,3,20000);expect(fxRouteDepth(f,20,8)).toBe(-32000);expect(fxRoutingUsage(f).connections).toBe(2);for(const s of [4,6,7])f=fxRoutePatch(f,20,s,1);expect(()=>validateFx(f)).toThrow();expect(fxRoutePatch(f,23,8,1)).toBe(f);expect(fxRoutePatch(f,20,1,1)).toBe(f);});
 it('charges shared routes once, includes them in the 32-connection budget and source hover',()=>{let p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);p.effects={...p.effects,order:[5]};const base=dspUsage(p);p={...p,effects:fxRoutePatch(p.effects,20,8,1234)};expect(dspUsage(p).units-base.units).toBe(3);expect(dspSourceContribution(p,8)).toBe(3);for(let i=0;i<32;++i)p=routePatch(p,i,1,1);expect(dspUsage(p).connections).toBe(33);expect(dspUsage(p).fits).toBe(false);});
 it('returns removed FX routing capacity without changing other cards',()=>{const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5,2]},20,8,30000),4,3,10000);const next=removeFx(f,5);expect(next.order).toEqual([2]);expect(fxRouteDepth(next,20,8)).toBe(0);expect(fxRouteDepth(next,4,3)).toBe(10000);});
 it('rejects imported graphs that exceed the shared voice/FX connection count',()=>{let p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);for(const id of [0,1,2,3,4,5,6,9,10,11,12,13,14,15,16,17])for(const source of [0,1])p=routePatch(p,id,source,1);p.effects=fxRoutePatch({...p.effects,order:[5]},20,8,1);expect(()=>physicalPresetFromUnknown(p)).toThrow(/capacity/);});
 it('round-trips filter, body, steps and all FX routes through the extended wire layout',()=>{const f=fxRoutePatch({...defaultFx(),order:[5,2]},20,8,-65536);const bytes=[19,...f.order,...Array(7-f.order.length).fill(0),...f.values.flat().flatMap(encodeU21),...f.steps.flatMap(encodeU21),...f.routes!.flatMap(v=>encodeU21(v+65536))];expect(bytes.length).toBe(404);expect(()=>decodeFx([18,...bytes.slice(1)])).toThrow(/Update Advanced firmware/);expect(decodeFx(bytes)).toEqual(f);});
 it.each([
  ['Physical Strings',undefined,{tool:'value',source:-1,values:[],finish:()=>{}}],
  ['Wavetable',undefined,undefined],
  ['Juno',classicEffects(4),undefined],
  ['DX7',classicEffects(5),undefined],
 ] as const)('exposes editable FX routes in %s',(_engine,available,targeting)=>{
  const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5]},20,8,40000),20,3,-8000);
  const html=renderToStaticMarkup(<FxRackEditor available={available} rack={f} onChange={()=>{}} targeting={targeting&&{...targeting,values:[]}}/>);
  expect(html.match(/class="route-chip"/g)).toHaveLength(2);
  expect(html).toContain('aria-label="Expression → Filter Cutoff +61%. Drag or use arrow keys to change, Delete to remove, Enter for options"');
  expect(html).toContain('aria-label="X tilt → Filter Cutoff -12%.');
 });
 it('rejects a Classic voice LFO masquerading as a shared FX source',()=>{const p=initialClassic(4);p.effects=fxRoutePatch({...p.effects,order:[5]},20,6,20000);expect(()=>classicFromUnknown(p)).toThrow(/shared LFO/);});
 it('shows the filter modes, source rings and the same targeting affordance',()=>{const f=fxRoutePatch({...defaultFx(),order:[5]},20,8,40000);const html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}} targeting={{tool:'modulate',source:8,values:[],finish:()=>{}}}/>);expect(html).toContain('Filter mode');for(const mode of ['Low-pass','Band-pass','High-pass'])expect(html).toContain(mode);expect(html).toContain('Expression to Filter Cutoff');expect(html).toContain('data-modulatable="true"');expect(html).toContain('data-source="Expression"');});
});
