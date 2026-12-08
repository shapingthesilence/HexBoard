import {describe,it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {modulationUsage,budgetAllows,sourceContribution,modulationCapacity} from './modulationBudget.ts';
import {ModulationBudget,budgetLevel,budgetNoticeStep} from './ModulationBudget.tsx';
import {initialPreset,physicalPresetFromUnknown,defaultModulation} from './schema.ts';
const empty=()=>({...initialPreset,routes:Array(99).fill(0),tiltRoutes:Array(66).fill(0),modulation:defaultModulation()});
describe('Shared modulation capacity',()=>{
 it('charges continuous destinations once and keeps strike-only routes inexpensive',()=>{const p=empty();p.routes[3]=1;expect(modulationUsage(p).units).toBe(1);p.routes[3]=0;p.routes[4]=1;expect(modulationUsage(p).units).toBe(10);p.modulation.routes[2]=1;expect(modulationUsage(p).units).toBe(13);p.modulation.routes[0]=1;expect(modulationUsage(p).units).toBe(22);});
 it('keeps dense modulation assignments for DSP admission',()=>{const p=empty();for(const id of [2,4,7,9,13,16,17,18])p.modulation.routes[id*2]=1000;expect(()=>physicalPresetFromUnknown(p)).not.toThrow();expect(modulationUsage(p).connections).toBe(8);for(let id=0;id<33;++id)if(![8,21,27,31].includes(id))p.modulation.routes[id*2]=1;expect(modulationUsage(p).units).toBeGreaterThan(modulationCapacity);expect(()=>physicalPresetFromUnknown(p)).not.toThrow();for(const id of [0,1,2,3])p.modulation.routes[id*2+1]=1;expect(physicalPresetFromUnknown(p).modulation.routes).toEqual(p.modulation.routes);expect(budgetAllows(p,0,5,0)).toBe(true);});
 it('previews marginal cost without mutating routes and frees capacity on removal',()=>{const p=empty(),before=JSON.stringify(p);expect(modulationUsage(p,{id:1,source:5,value:1}).units).toBe(11);expect(JSON.stringify(p)).toBe(before);p.modulation.routes[2]=-500;expect(sourceContribution(p,5)).toBe(11);expect(modulationUsage(p,{id:1,source:5,value:500}).units).toBe(11);expect(modulationUsage(p,{id:1,source:5,value:0}).units).toBe(0);});
 it('renders a compact accessible bar with distinct available and projected capacity',()=>{const html=renderToStaticMarkup(createElement(ModulationBudget,{used:30,connections:5,projected:41}));expect(html).toContain('role="meter"');expect(html).toContain('budget-preview');expect(html).toContain('+11 units');expect(html).toContain('budget-used');const full=renderToStaticMarkup(createElement(ModulationBudget,{used:90,connections:20,projected:100}));expect(full).toContain('data-over="true"');expect(full).toContain('exceeds capacity');});
 it('reveals a fixed gradient as it fills, warms the readout only near the limit, and flashes on a refusal',()=>{
  expect([0,60,84,85,94,95,120].map(u=>budgetLevel(u,100))).toEqual(['ok','ok','ok','near','near','full','full']);
  const half=renderToStaticMarkup(createElement(ModulationBudget,{used:50,connections:1,capacity:100,projected:70,contribution:20}));
  expect(half).toContain('clip-path:inset(0 50% 0 0%)');expect(half).toContain('clip-path:inset(0 50% 0 30%)');expect(half).toContain('clip-path:inset(0 30% 0 50%)');
  const calm=renderToStaticMarkup(createElement(ModulationBudget,{used:30,connections:1,capacity:100})),full=renderToStaticMarkup(createElement(ModulationBudget,{used:97,connections:1,capacity:100,flash:2}));
  expect(calm).toContain('data-level="ok"');expect(calm).not.toContain('data-flash');
  expect(full).toContain('data-level="full"');expect(full).toContain('data-flash="true"');
 });
 it('withdraws a budget-full notice once the budget comes back down, and measures each refusal from its own level',()=>{
  const full='DSP budget full. Reduce modulation or another stage first.';
  let st=budgetNoticeStep({seen:0},full,950,1);expect(st).toEqual({at:950,seen:1,clear:false});
  st=budgetNoticeStep(st,full,960,1);expect(st.clear).toBe(false);
  st=budgetNoticeStep(st,full,940,1);expect(st.clear).toBe(true);
  st=budgetNoticeStep({seen:1},full,990,2);expect(st).toEqual({at:990,seen:2,clear:false});
  expect(budgetNoticeStep({at:990,seen:2},full,995,2).clear).toBe(false);
  expect(budgetNoticeStep({at:990,seen:2},'Sound updated · play the keys.',100,2)).toEqual({seen:2,clear:false});
 });
});
