import {describe,it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ModulationBudget,budgetLevel,budgetNoticeStep} from './ModulationBudget.tsx';
describe('DSP budget meter',()=>{
 it('renders a compact accessible bar with distinct available and projected capacity',()=>{const html=renderToStaticMarkup(createElement(ModulationBudget,{used:30,connections:5,projected:41,capacity:96}));expect(html).toContain('role="meter"');expect(html).toContain('budget-preview');expect(html).toContain('+11 units');expect(html).toContain('budget-used');const full=renderToStaticMarkup(createElement(ModulationBudget,{capacity:96,used:90,connections:20,projected:100}));expect(full).toContain('data-over="true"');expect(full).toContain('exceeds capacity');});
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
