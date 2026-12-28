import {describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {OverBudgetDialog} from '../../components/EditorBar.tsx';
import {ModulationBudget} from './ModulationBudget.tsx';
import {dspLimitUs,physicalCost} from './dspBudget.ts';
import {budgetPercent,overBudget,silentText,soundCost} from './overBudget.ts';
import {exciterValues,factoryPhysicalPresets,initialPreset} from './schema.ts';
import {factoryWavetablePresets} from './assets/factorySounds.ts';

/** Every costly part at once: more than any board can play. */
const heavy=()=>{
  const p=structuredClone(initialPreset);
  p.parameters[21]=exciterValues.ebow;p.parameters[26]=p.parameters[28]=p.parameters[29]=65535;p.parameters[27]=65535;
  p.effects.order=[1,2,3,4,5,6,7];p.effects.values[4][0]=65535;p.modulation.settings[174]=2;
  return p;
};

describe('a sound past the DSP budget',()=>{
  it('is told apart from one that fits, in either synth',()=>{
    expect(overBudget(heavy())).toBe(true);expect(overBudget(initialPreset)).toBe(false);
    for(const p of [...factoryPhysicalPresets,...factoryWavetablePresets])expect(overBudget(p),p.name).toBe(false);
    expect(soundCost(heavy()).us).toBe(physicalCost(heavy()).us);
  });
  it('never reads as 100% when it is just past the limit',()=>{expect(budgetPercent(dspLimitUs)).toBe(100);expect(budgetPercent(dspLimitUs+1)).toBe(101);});
  it('asks before it opens, says the board stays silent, and rests on Cancel',()=>{
    const html=renderToStaticMarkup(createElement(OverBudgetDialog,{name:'River Reeds',percent:110,onOpen:()=>{},onCancel:()=>{}}));
    expect(html).toContain('role="alertdialog"');expect(html).toContain('Your HexBoard cannot play “River Reeds”');expect(html).toContain('110%');expect(html).toContain('stays silent until the sound fits');
    expect(html).toMatch(/<button[^>]*autofocus[^>]*>Cancel<\/button>/i);expect(html).toContain('Open anyway');
  });
  it('says why nothing plays and what to turn down',()=>{
    expect(silentText(' ',dspLimitUs+1)).toContain('“Untitled” needs 101%');expect(silentText('Reeds',3135)).toMatch(/^Not playing: .*It plays as soon as it fits\.$/);
  });
  it('shows on the meter how far over it is, and that it is not playing',()=>{
    const meter=(silent:boolean)=>renderToStaticMarkup(createElement(ModulationBudget,{label:'DSP budget',used:dspLimitUs*1.1,connections:4,silent}));
    expect(meter(true)).toContain('not playing');expect(meter(true)).toContain('data-over="true"');expect(meter(false)).not.toContain('not playing');
  });
});
