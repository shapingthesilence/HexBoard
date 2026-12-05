import {describe,it,expect} from 'vitest';import {renderToStaticMarkup} from 'react-dom/server';
import {defaultFx,validateFx,fxRow,fxSharedRow,fxShared,fxInputUnity,sharedFx,fxNeutral,effectDescription,roomDecaySeconds,roomScale,initialPreset,physicalPresetFromUnknown,eqBell,eqDefaults,crusherDefaults,eqDefaults2,eqDefaults3,filterQ,fxFilterDefaultResonance,fxOutputCell,gainWord,gainText,fxCrusher} from './schema.ts';
import {eqBands,eqResponseDb} from './eqResponse.ts';import {filterResponse} from './FilterResponse.tsx';
import {removeFx,moveFx,fxRoutePatch,fxRouteDepth,fxRoutingUsage} from './fxRouting.ts';import {dspUsage,dspSourceContribution,routePatch} from './dspBudget.ts';
import {initialClassic,classicFromUnknown,classicEffects} from './classicSchema.ts';
import {FxRackEditor} from './FxRackEditor.tsx';import {decodeFx} from './client.ts';import {encodeU21} from '../../protocol/index.ts';
describe('FX filter and global routing',()=>{
 it('moves one effect to a slot among the others, clamped to the chain',()=>{const order=[1,2,3,4];expect(moveFx(order,1,2)).toEqual([2,3,1,4]);expect(moveFx(order,4,0)).toEqual([4,1,2,3]);expect(moveFx(order,2,1)).toEqual(order);expect(moveFx(order,3,9)).toEqual([1,2,4,3]);expect(moveFx(order,3,-1)).toEqual([3,1,2,4]);});
 it('upgrades six-row, 70-route racks with a default ensemble and keeps their routes',()=>{const f=fxRoutePatch(defaultFx(),20,8,-4000);const old={...f,values:f.values.slice(0,6).map((row,i)=>i===1?[row[0],16413,row[2],row[3]]:i===5?[65535,0,65535,0]:row),routes:f.routes!.slice(0,70)};expect(validateFx(old)).toEqual(f);});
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
  const old={...f,order:[5,7],values:f.values.slice(0,9).map((row,i)=>i===5?[40000,32768,65535,0]:i===7?[40000,20000,32768,50000]:row),routes:f.routes!.slice(0,80)};
  const next=validateFx(old);
  // Linear half scale was Q 4.25; the mid knob's centre was 1.265 kHz.
  expect(filterQ(next.values[5][1])).toBeCloseTo(4.25,2);expect(eqBell.value(next.values[7][2])).toBeCloseTo(200*2**(5.321928/2),0);
  expect([next.values[7][0],next.values[7][1],next.values[7][3]]).toEqual([40000,20000,50000]);
  expect(next.values.slice(9)).toEqual([crusherDefaults(),eqDefaults2(),eqDefaults3()]);expect(next.routes).toEqual(f.routes);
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
 it('adds the Bitcrusher with its three knobs and clears its routes when it leaves',()=>{
  const f=fxRoutePatch({...defaultFx(),order:[8,2]},36,7,20000),html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}}/>);
  for(const label of ['Bitcrusher','Bit depth','Sample rate','8.0 bits','11.0 kHz'])expect(html).toContain(label);
  const next=removeFx(f,8);expect(next.order).toEqual([2]);expect(fxRouteDepth(next,36,7)).toBe(0);
  expect(dspUsage({...physicalPresetFromUnknown(initialPreset),effects:{...defaultFx(),order:[8]}}).units-dspUsage({...physicalPresetFromUnknown(initialPreset),effects:defaultFx()}).units).toBe(60);
 });
 it('places Ensemble voices beside its Mix, Width and Rate controls',()=>{const html=renderToStaticMarkup(<FxRackEditor rack={{...defaultFx(),order:[6]}} onChange={()=>{}}/>);for(const label of ['Mix','Width','Rate'])expect(html).toContain(`<strong>${label}</strong>`);expect(html).toContain('aria-label="Ensemble voices"');expect(html).toContain('×1.00');});
 it('upgrades five-row sounds with a bypass-neutral filter and no routes',()=>{const f=defaultFx();expect(validateFx({...f,values:f.values.slice(0,5).map((row,i)=>i===1?[row[0],16413,row[2],row[3]]:row),routes:undefined})).toEqual(f);expect(fxRow(5)).toBe(5);expect(()=>validateFx({...f,values:f.values.map((r,i)=>i===5?[...r.slice(0,3),3]:r)})).toThrow();});
 it('keeps signed source depths independent and bounds targets',()=>{let f=fxRoutePatch(defaultFx(),20,8,-32000);f=fxRoutePatch(f,20,3,20000);expect(fxRouteDepth(f,20,8)).toBe(-32000);expect(fxRoutingUsage(f).connections).toBe(2);for(const s of [4,6,7])f=fxRoutePatch(f,20,s,1);expect(()=>validateFx(f)).toThrow();expect(fxRoutePatch(f,23,8,1)).toBe(f);expect(fxRoutePatch(f,20,1,1)).toBe(f);});
 it('charges shared routes once, includes them in the 32-connection budget and source hover',()=>{let p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);p.effects={...p.effects,order:[5]};const base=dspUsage(p);p={...p,effects:fxRoutePatch(p.effects,20,8,1234)};expect(dspUsage(p).units-base.units).toBe(3);expect(dspSourceContribution(p,8)).toBe(3);for(let i=0;i<32;++i)p=routePatch(p,i,1,1);expect(dspUsage(p).connections).toBe(33);expect(dspUsage(p).fits).toBe(false);});
 it('returns removed FX routing capacity without changing other cards',()=>{const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5,2]},20,8,30000),4,3,10000);const next=removeFx(f,5);expect(next.order).toEqual([2]);expect(fxRouteDepth(next,20,8)).toBe(0);expect(fxRouteDepth(next,4,3)).toBe(10000);});
 it('rejects imported graphs that exceed the shared voice/FX connection count',()=>{let p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);for(const id of [0,1,2,3,4,5,6,9,10,11,12,13,14,15,16,17])for(const source of [0,1])p=routePatch(p,id,source,1);p.effects=fxRoutePatch({...p.effects,order:[5]},20,8,1);expect(()=>physicalPresetFromUnknown(p)).toThrow(/capacity/);});
 it('round-trips filter, body, steps and all FX routes through the extended wire layout',()=>{const f=fxRoutePatch({...defaultFx(),order:[5,2]},20,8,-65536);const bytes=[20,...f.order,...Array(8-f.order.length).fill(0),...f.values.flat().flatMap(encodeU21),...f.steps.flatMap(encodeU21),...f.routes!.flatMap(v=>encodeU21(v+65536))];expect(bytes.length).toBe(501);expect(()=>decodeFx([19,...bytes.slice(1)])).toThrow(/Update Advanced firmware/);expect(decodeFx(bytes)).toEqual(f);});
 it.each([
  ['Physical Strings',undefined,{tool:'value',source:-1,values:[],finish:()=>{}}],
  ['Wavetable',undefined,undefined],
  ['Juno',classicEffects(4),undefined],
  ['DX7',classicEffects(5),undefined],
 ] as const)('exposes editable FX routes in %s',(_engine,available,targeting)=>{
  const f=fxRoutePatch(fxRoutePatch({...defaultFx(),order:[5]},20,8,40000),20,3,-8000);
  const html=renderToStaticMarkup(<FxRackEditor available={available} rack={f} onChange={()=>{}} targeting={targeting&&{...targeting,values:[]}}/>);
  // Two modulations on one knob: a dot each, and the chip of the one being edited.
  expect(html.match(/class="route-chip"/g)).toHaveLength(1);expect(html.match(/class="route-pick"/g)).toHaveLength(2);
  expect(html).toContain('aria-label="X tilt → Filter Cutoff -12%. Drag or use arrow keys to change, Delete to remove, Enter for options"');
  expect(html).toContain('aria-label="Expression +61%"');expect(html).toContain('aria-label="Modulations on Filter Cutoff"');
 });
 it('rejects a Classic voice LFO masquerading as a shared FX source',()=>{const p=initialClassic(4);p.effects=fxRoutePatch({...p.effects,order:[5]},20,6,20000);expect(()=>classicFromUnknown(p)).toThrow(/shared LFO/);});
 it('shows the filter modes, source rings and the same targeting affordance',()=>{const f=fxRoutePatch({...defaultFx(),order:[5]},20,8,40000);const html=renderToStaticMarkup(<FxRackEditor rack={f} onChange={()=>{}} targeting={{tool:'modulate',source:8,values:[],finish:()=>{}}}/>);expect(html).toContain('Filter mode');for(const mode of ['Low-pass','Band-pass','High-pass'])expect(html).toContain(mode);expect(html).toContain('Expression to Filter Cutoff');expect(html).toContain('data-modulatable="true"');expect(html).toContain('data-source="Expression"');});
});
