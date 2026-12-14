import {describe,it,expect} from 'vitest';import {renderToStaticMarkup} from 'react-dom/server';
import {ModulationBudget} from './ModulationBudget.tsx';
import {PerformanceRow} from './PerformanceRow.tsx';import {ControllerControls} from './ControllerControls.tsx';
import {MonoControls,MonoOptions,glideTime,glidePosition} from './MonoControls.tsx';import {defaultMono,polyGlide,validateMono,withPolyGlide} from './mono.ts';
import {initialPreset,physicalPresetFromUnknown} from './schema.ts';import {physicalCost,dspAllows} from './dspBudget.ts';import {samePhysicalSound} from './physicalHistory.ts';
describe('Physical mono modes',()=>{
 it('places voice modes beside the arp without a separate settings row',()=>{
  const html=renderToStaticMarkup(<PerformanceRow voiceControls={<MonoControls disabled={false} onChange={()=>{}}/>}/>);
  expect(html).toContain('aria-label="Enable arpeggiator"');expect(html).toContain('aria-label="Voice mode"');expect(html.indexOf('aria-label="Voice mode"')).toBeLessThan(html.indexOf('class="performance-clock"'));expect(html).not.toContain('Glide time');
  expect(renderToStaticMarkup(<ControllerControls disabled={false} onState={()=>{}}/>)).toBe('');
 });
 it('validates bounded settings and preserves old poly patches',()=>{
  expect(validateMono(undefined)).toEqual(defaultMono());for(const flags of [3,12,128,-1])expect(()=>validateMono({flags,glideMs:0})).toThrow();expect(()=>validateMono({flags:2,glideMs:5001})).toThrow();
  const p=physicalPresetFromUnknown({...initialPreset,mono:undefined});expect(p.mono).toEqual(defaultMono());
  expect(physicalPresetFromUnknown({...p,mono:{flags:2|8|16|32|64,glideMs:3000}}).mono).toEqual({flags:122,glideMs:3000});
 });
 it('reserves fixed rack cost and gives one object a lower DSP cost',()=>{
  const p=physicalPresetFromUnknown(initialPreset),mono={...p,mono:{flags:2,glideMs:1000}};
  expect(physicalCost(mono).us).toBeLessThan(physicalCost(p).us);expect(dspAllows(p,mono)).toBe(true);expect(renderToStaticMarkup(<ModulationBudget mono label='DSP budget' used={700} capacity={2873} connections={4}/>)).toContain('one string');
  const rack={...mono,effects:{...mono.effects,order:[1,2,3,4]}};expect(physicalCost(rack).us-physicalCost(mono).us).toBe(520);
  expect(samePhysicalSound(p,mono)).toBe(false);expect(samePhysicalSound(mono,{...mono,mono:{flags:2,glideMs:2000}})).toBe(false);
 });
 it('keeps poly compact and exposes complete mono playing controls',()=>{
  const render=(flags:number)=>renderToStaticMarkup(<MonoControls value={{flags,glideMs:100}} disabled={false} onChange={()=>{}}/>);
  expect(render(0)).not.toContain('Mono note priority');expect(render(2)).toContain('Mono settings');expect(render(2)).not.toContain('Glide time');const mono=renderToStaticMarkup(<MonoOptions value={{flags:2,glideMs:100}} disabled={false} onChange={()=>{}}/>);for(const name of ['Mono note priority','Glide time','Glide trigger','Glide timing','Legato velocity'])expect(mono).toContain(name);
  expect(renderToStaticMarkup(<MonoOptions value={{flags:1,glideMs:0}} disabled={false} onChange={()=>{}}/>)).not.toContain('Legato velocity');
 });
});

describe('Glide time',()=>{
 it('steps finely through short legato glides and still reaches five seconds',()=>{
  const short=Array.from({length:201},(_,i)=>glideTime(i)).filter(ms=>ms>0&&ms<=40);
  expect(short.length).toBeGreaterThan(30);
  for(let i=1;i<short.length;++i)expect(short[i]-short[i-1]).toBeLessThanOrEqual(1);
  expect(glideTime(1000)).toBe(5000);expect(glideTime(0)).toBe(0);
  for(const ms of [0,5,13,18,25,40,300,5000])expect(Math.abs(glideTime(glidePosition(ms))-ms)).toBeLessThanOrEqual(Math.max(1,ms*.02));
 });
});

describe('Poly glide',()=>{
 const options=(value:Parameters<typeof polyGlide>[0])=>renderToStaticMarkup(<MonoOptions value={value} disabled={false} onChange={()=>{}}/>);
 it('offers the two places to slide from only when several notes sound',()=>{
  const poly=options({flags:16,glideMs:200,poly:2});
  for(const name of ['Glide time','Last note','Nearest note','Glide trigger','Glide timing'])expect(poly).toContain(name);
  for(const name of ['Mono note priority','Legato velocity'])expect(poly).not.toContain(name);
  expect(options({flags:17,glideMs:200,poly:2})).not.toContain('Nearest note');
  expect(poly.match(/aria-pressed="true"[^>]*>([^<]*)/)?.[1]).toBe('Nearest note');
 });
 it('shows an older sound as it plays: its glide time waits for a mono mode',()=>{
  const old={flags:0,glideMs:300};expect(validateMono(old)).toEqual(old);expect(polyGlide(old)).toEqual({ms:0,nearest:false,always:true,perOctave:false});expect(options(old)).toContain('0 ms');
  const next=withPolyGlide(old,{...polyGlide(old),ms:80,nearest:true});expect(next).toEqual({flags:16,glideMs:80,poly:2});expect(polyGlide(validateMono(next))).toEqual({ms:80,nearest:true,always:true,perOctave:false});
  expect(()=>validateMono({...old,poly:3})).toThrow();
  const p=physicalPresetFromUnknown({...initialPreset,mono:next});expect(p.mono).toEqual(next);expect(samePhysicalSound(p,{...p,mono:{...next,poly:1}})).toBe(false);
 });
});
