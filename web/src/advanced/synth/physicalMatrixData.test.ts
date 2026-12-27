import {it,expect} from 'vitest';
import {initialPreset,physicalPresetFromUnknown,prunePhysicalMatrix,effectiveParameters} from './schema.ts';
import {physicalCost} from './dspBudget.ts';
import {curveWordsOf,matrixCurvePresets} from './wavetableSchema.ts';
import {parameterPatch,routePatch} from './physicalRoutes.ts';
import {connectionScale,writeModifier,moveCell,routeCurve,matrixModifiers,cellOf,rackStart,coarseStart,moreRackStart,rackCell,rackIndex,rackCellAt} from './physicalMatrixData.ts';
const cell=cellOf(23,5);
const base=[...Array(96).fill(0),...matrixCurvePresets.flatMap(c=>curveWordsOf(c.nodes))];
base[0]=cell+(3<<10);
const words=writeModifier(base,0,{route:cell,source:8,curve:0,depth:-32767});
it('round trips signed matrix words, source order and bypassed connections',()=>{
  const p=physicalPresetFromUnknown({...initialPreset,matrix:words});
  expect(matrixModifiers(p.matrix!)[0]).toEqual({route:cell,source:8,curve:0,depth:-32767});
  expect(connectionScale(words,cell,Array(12).fill(.25))).toBe(.75);
  expect(prunePhysicalMatrix({...p,bypassed:{'23:5':1000}})).toBe(p.matrix);
  expect(prunePhysicalMatrix(p)?.slice(0,96).some(Boolean)).toBe(false);
  const next=moveCell(words,cell,cell+1);
  expect(routeCurve(next,cell+1)).toBe(3);
  expect(matrixModifiers(next)[0].route).toBe(cell+1);
});
it('prices and previews a shaped route with a modifier',()=>{
  const p=routePatch(parameterPatch(initialPreset,21,65535),23,5,16384);
  const shaped={...p,matrix:words},sources=Array(12).fill(0);
  sources[5]=.5;sources[11]=1;
  expect(physicalCost(shaped).us-physicalCost(p).us).toBe(11);
  expect(effectiveParameters(shaped,sources)[23]).toBeCloseTo(p.parameters[23]/65535);
  sources[11]=0;
  expect(effectiveParameters(shaped,sources)[23]).toBeCloseTo(p.parameters[23]/65535+.125);
});
it('rejects corrupt curves, duplicate assignments and per-note sources on shared effects',()=>{
  const perNote=writeModifier(base,0,{route:rackStart,source:1,curve:0,depth:2000});
  expect(()=>physicalPresetFromUnknown({...initialPreset,matrix:perNote})).toThrow(/matrix/);
  // The cell after the last one: the Delay's rack cells now follow the string's.
  for(const [i,v] of [[96,9],[1,base[0]],[48,moreRackStart+22],[50,32768],[49,15]]){
    const bad=[...words];bad[i]=v;
    expect(()=>physicalPresetFromUnknown({...initialPreset,matrix:bad})).toThrow(/matrix/);
  }
});

it('keeps the cells released sounds address and puts the rack targets added since after everything else',()=>{
  // As physical_matrix.h has them: the first twenty targets from 408, Coarse at 548, the Delay's three from 829.
  expect([rackStart,coarseStart,moreRackStart]).toEqual([408,548,829]);
  expect(rackCellAt(0)).toBe(408);expect(rackCellAt(139)).toBe(547);expect(rackCellAt(140)).toBe(829);expect(rackCellAt(160)).toBe(849);
  for(let i=0;i<161;i++){expect(rackCell(rackCellAt(i))).toBe(true);expect(rackIndex(rackCellAt(i))).toBe(i);}
  for(const cell of [407,548,828,850])expect(rackCell(cell)).toBe(false);
  // A modifier on a Delay connection is a rack modifier like the others: global sources only.
  const onDelay=writeModifier(base,0,{route:rackCellAt(140),source:3,curve:0,depth:2000});
  expect(physicalPresetFromUnknown({...initialPreset,matrix:onDelay}).matrix).toEqual(onDelay);
  expect(()=>physicalPresetFromUnknown({...initialPreset,matrix:writeModifier(base,0,{route:rackCellAt(140),source:1,curve:0,depth:2000})})).toThrow(/matrix/);
});

it('keeps Coarse curves and modifiers across save and bypass for every source',()=>{
  for(let source=0;source<12;source++){
    const target=cellOf(34,source);
    expect(target).toBe(coarseStart+source);
    const matrix=moveCell(words,cell,target);
    const p=physicalPresetFromUnknown({...routePatch(initialPreset,34,source,32000),matrix});
    expect(prunePhysicalMatrix(p)).toEqual(matrix);
    expect(prunePhysicalMatrix({...initialPreset,matrix,bypassed:{['34:'+source]:32000}})).toEqual(matrix);
    expect(prunePhysicalMatrix({...initialPreset,matrix})?.slice(0,96).some(Boolean)).toBe(false);
  }
});

it('round trips ratio tuning and shaped string and shared body routes without aliasing rack cells',()=>{
  const p=structuredClone(initialPreset);
  p.modulation.settings[174]=289;
  let next=p;
  for(let id=35;id<=42;id++){
    const target=cellOf(id,11);
    expect(target).toBe(571+12*(id-35));
    const matrix=moveCell(words,cell,target);
    next=physicalPresetFromUnknown({...routePatch(next,id,11,32000),matrix});
    expect(prunePhysicalMatrix(next)).toEqual(matrix);
  }
  expect(next.modulation.settings[174]).toBe(289);
  expect(()=>physicalPresetFromUnknown(routePatch(next,39,1,32000))).toThrow();
  const bad=writeModifier(base,0,{route:cellOf(42,11),source:1,curve:0,depth:2000});
  expect(()=>physicalPresetFromUnknown({...next,matrix:bad})).toThrow();
});

it('keeps the Contour base and every per-note source separate from resonance banks',()=>{
  for(let source=0;source<12;source++){
    const target=cellOf(43,source);
    expect(target).toBe(coarseStart+108+source);
    const matrix=writeModifier(moveCell(words,cell,target),0,{route:target,source:1,curve:2,depth:15000});
    const p=physicalPresetFromUnknown({...routePatch(parameterPatch(initialPreset,43,31000),43,source,32000),matrix});
    expect(prunePhysicalMatrix(p)).toEqual(matrix);
    expect(p.modulation.settings[292]).toBe(31000);
    expect(p.modulation.settings[326+source]).not.toBe(32768);
    expect(p.modulation.settings.slice(293,326)).toEqual(Array(33).fill(0));
    expect(p.effects.values[4]).toEqual(initialPreset.effects.values[4]);
  }
});

it('appends Key tracking without shifting old cells and keeps curves and modifiers on recall',()=>{
  const prior=structuredClone(initialPreset);
  prior.modulation.settings.length=340;
  const p=physicalPresetFromUnknown(prior);
  expect(p.modulation.settings.slice(340,384)).toEqual(Array(44).fill(32768));
  expect(cellOf(43,11)).toBe(667);
  const key=cellOf(23,12);
  expect(key).toBe(691);
  const matrix=writeModifier(moveCell(base,cell,key),0,{route:key,source:13,curve:0,depth:32767});
  const next=physicalPresetFromUnknown({...routePatch(p,23,12,16384,1),matrix});
  expect(next.modulation.settings[386]).toBe(1<<14);
  expect(prunePhysicalMatrix(next)).toBe(next.matrix);
  expect(matrixModifiers(matrix)[0].source).toBe(13);
  expect(routeCurve(matrix,key)).toBe(3);
  expect(connectionScale(matrix,key,[...Array(12).fill(0),.25])).toBe(.25);
  expect(prunePhysicalMatrix(routePatch(next,23,12,0))?.slice(0,96).some(Boolean)).toBe(false);
  expect(()=>physicalPresetFromUnknown(routePatch(p,39,12,4000))).toThrow();
});
