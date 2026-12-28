import {describe,expect,it} from 'vitest';
import {dspAccepts,dspLimitUs,physicalCost} from './dspBudget.ts';
import {Range} from './modulation.ts';
import {cellOf,curvesAt,matrixModifiers,routeCurve,writeModifier} from './physicalMatrixData.ts';
import {detailBase,exciterEdits,exciterPatch,idleControl,parameterPatch,physicalSourceCount,playingDepth,routeDepth,routePatch,routeRange} from './physicalRoutes.ts';
import {effectiveParameters,exciterValues,initialPreset,physicalPresetFromUnknown,type PhysicalPreset} from './schema.ts';
import {curveWordsOf,matrixCurvePresets} from './wavetableSchema.ts';

const plain=()=>{const p=physicalPresetFromUnknown(initialPreset);p.routes.fill(0);return p;};
const sample={...initialPreset.sample,enabled:true,frames:[0,1000,-1000,0]};
const waiting=(p:PhysicalPreset)=>Array.from({length:35},(_,id)=>id).filter(id=>idleControl(p,id));
import {pitchWords} from "./modSpring.ts";
const contact=(mode:number)=>Math.round(mode*65535/4);

describe('controls out of use',()=>{
  it('follow the exciter, its recording and Contact',()=>{
    const p=plain(),off=[9,10,11,13,16,17,18,19,20,24,25];
    expect(waiting(p)).toEqual([...off,22,23,30,32].sort((a,b)=>a-b));
    expect(waiting({...p,sample})).toEqual([2,12,...off,22,23,30].sort((a,b)=>a-b));
    expect(waiting({...parameterPatch(p,21,exciterValues.reed),sample})).toEqual([2,12,...off,30,32].sort((a,b)=>a-b));
    const inUse=(mode:number)=>off.filter(id=>!idleControl(parameterPatch(p,8,contact(mode)),id));
    expect(inUse(2)).toEqual([9,10,11,13,16]);expect(inUse(3)).toEqual([9,10,16]);expect(inUse(4)).toEqual([16,17,18,19,20,24,25]);
  });
  it('keep connections that play, show and cost nothing until they are back',()=>{
    const p=plain(),routed=[[22,1],[23,6],[23,9],[17,11],[9,7],[32,0]].reduce((q,[id,s])=>routePatch(q,id,s,20000),p);
    expect(physicalCost(routed)).toEqual(physicalCost(p));
    expect(effectiveParameters(routed,Array(12).fill(1))).toEqual(effectiveParameters(p,Array(12).fill(1)));
    const rattle=parameterPatch(routed,8,contact(2));
    expect(physicalCost(rattle).us-physicalCost(parameterPatch(p,8,contact(2))).us).toBe(7);
    expect(playingDepth(rattle,9,7)).toBe(20000);expect(playingDepth(rattle,17,11)).toBe(0);expect(routeDepth(rattle,17,11)).toBeCloseTo(20000,-1);
  });
});

describe('changing exciter',()=>{
  const cell=cellOf(2,0);
  const words=[...Array(curvesAt).fill(0),...matrixCurvePresets.flatMap(c=>curveWordsOf(c.nodes))];words[0]=cell|(3<<10);
  const strike=():PhysicalPreset=>{
    let p=routePatch(plain(),2,0,30000);
    p=routePatch(p,2,9,-20000);p=routePatch(p,12,11,16000,Range.Unipolar);p=routePatch(p,12,6,9000,Range.Bipolar);
    return {...p,matrix:writeModifier(words,0,{route:cell,source:8,curve:2,depth:-9000}),bypassed:{'12:1':12000,'5:1':7000}};
  };
  it('keeps every connection on the pad, with its range, curve, modifier and bypass',()=>{
    const p=strike(),bow=exciterPatch(p,exciterValues.reed);
    expect(routeDepth(bow,23,0)).toBe(30000);expect(routeDepth(bow,23,9)).toBeCloseTo(-20000,-1);
    expect([routeDepth(bow,22,11),routeRange(bow,22,11)]).toEqual([routeDepth(p,12,11),Range.Unipolar]);
    expect([routeDepth(bow,22,6),routeRange(bow,22,6)]).toEqual([9000,Range.Bipolar]);
    expect(routeCurve(bow.matrix!,cellOf(23,0))).toBe(3);expect(matrixModifiers(bow.matrix!)[0].route).toBe(cellOf(23,0));
    expect(bow.bypassed).toEqual({'22:1':12000,'5:1':7000});
    for(const id of [2,12])for(let s=0;s<physicalSourceCount;++s)expect(routeDepth(bow,id,s)).toBe(0);
    // The knobs keep their own values, and it all comes back.
    expect(bow.parameters.filter((_,i)=>i!==21)).toEqual(p.parameters.filter((_,i)=>i!==21));
    expect(exciterPatch(bow,0)).toEqual(p);
    expect(physicalPresetFromUnknown(bow).matrix).toEqual(bow.matrix);
  });
  it('moves nothing between exciters that share a pad, Sample included',()=>{
    const p=strike();
    expect(exciterPatch(p,exciterValues.felt)).toEqual(parameterPatch(p,21,exciterValues.felt));
    expect(routeDepth(exciterPatch(p,0,sample),2,0)).toBe(30000);
    const bow=exciterPatch(p,exciterValues.reed);expect(exciterPatch(bow,exciterValues.jet)).toEqual(parameterPatch(bow,21,exciterValues.jet));
    expect(routeDepth(exciterPatch(exciterPatch(p,0,sample),exciterValues.jet,initialPreset.sample),23,0)).toBe(30000);
  });
  it('replaces what waited on the arriving pad, unless this pad had nothing',()=>{
    const both=routePatch(routePatch(plain(),2,0,30000),23,6,8000),bow=exciterPatch(both,65535);
    expect([routeDepth(bow,23,0),routeDepth(bow,23,6)]).toEqual([30000,0]);
    expect(routeDepth(exciterPatch(routePatch(plain(),23,6,8000),65535),23,6)).toBe(8000);
  });
  it('reaches the board in steps it accepts whenever it accepts the whole change',async()=>{
    // A board that keeps what it is sent and refuses what does not fit.
    const board=(p:PhysicalPreset)=>{
      const b={sound:p,refused:0},take=async(next:PhysicalPreset)=>{if(dspAccepts(physicalCost(b.sound).us,physicalCost(next).us))b.sound=next;else b.refused++;return {} as never;};
      const table=(key:'routes'|'tiltRoutes'|'controllerRoutes',width:number)=>(id:number,s:number,word:number)=>take({...b.sound,[key]:(b.sound[key]??Array(66).fill(0)).map((v,i)=>i===id*width+s?word:v)});
      return Object.assign(b,{parameter:(id:number,value:number)=>take(parameterPatch(b.sound,id,value)),route:table('routes',3),tiltRoute:table('tiltRoutes',2),controllerRoute:table('controllerRoutes',2),
        modRoute:(id:number,s:number,word:number)=>take({...b.sound,modulation:{...b.sound.modulation,routes:b.sound.modulation.routes.map((v,i)=>i===id*2+s?word:v)}}),
        modSetting:(id:number,value:number)=>take({...b.sound,modulation:{...b.sound.modulation,settings:b.sound.modulation.settings.map((v,i)=>i===id?value:v)}}),
        setMatrix:(matrix:number[])=>take({...b.sound,matrix}),setSample:(sample:PhysicalPreset['sample'])=>take({...b.sound,sample})});
    };
    let full=strike();for(const pad of [2,12])for(let s=0;s<physicalSourceCount;++s)full=routePatch(full,pad,s,5000+s);
    // Filled until the reed just fits.
    let heavy:PhysicalPreset=parameterPatch({...full,effects:{...full.effects,order:[2,5,6,1]}},29,30000);
    for(const id of [0,1,3,4,5,6,14,15])for(let s=0;s<physicalSourceCount&&dspLimitUs-physicalCost(exciterPatch(heavy,exciterValues.reed)).us>=7;++s)heavy=routePatch(heavy,id,s,9000);
    const reed=exciterPatch(heavy,exciterValues.reed);expect(dspLimitUs-physicalCost(reed).us).toBeGreaterThanOrEqual(0);expect(dspLimitUs-physicalCost(reed).us).toBeLessThan(7);
    // Bounce and Marbles, alone and with the Partner, cost more on a bow than on a strike.
    const touched=[1,4].flatMap(mode=>[0,289].map(partner=>{const p=parameterPatch(strike(),8,contact(mode));return {...p,modulation:{...p.modulation,settings:p.modulation.settings.map((v,i)=>i===pitchWords.partner?partner:v)}};}))
      .flatMap(p=>[exciterValues.reed,exciterValues.ebow,65535].flatMap(e=>[[p,exciterPatch(p,e)],[exciterPatch(p,e),exciterPatch(exciterPatch(p,e),0)]]))
      .filter(([from,to])=>dspAccepts(physicalCost(from).us,physicalCost(to).us));expect(touched.length).toBeGreaterThan(16);
    for(const [from,to] of [...touched,[strike(),exciterPatch(strike(),65535)],[heavy,reed],[reed,exciterPatch(reed,0)],[strike(),exciterPatch(strike(),0,sample)]]){
      const b=board(from);for(const [,send] of exciterEdits(from,to))await send(b);
      expect(b.refused).toBe(0);expect({...b.sound,bypassed:undefined}).toEqual({...to,bypassed:undefined});
    }
  });
});

it('preserves the first Partner controls while centering fine pitch on earlier sounds',()=>{
  for(const length of [470,486,502,503,504,519]){
    const p=plain();
    p.modulation.settings[390]=42000;
    p.modulation.settings.length=length;
    const {settings}=physicalPresetFromUnknown(p).modulation;
    expect(settings[390]).toBe(42000);
    expect(settings[486]).toBe(32768);
    expect(settings[502]).toBe(0);  // Partner follows String, as it always did.
    expect(settings[503]).toBe(100);  // String and Partner stay together.
    expect(settings).toHaveLength(535);
  }
});

it('keeps Partner and Hold independent across every source and legacy sound reload',()=>{
  let p=plain();
  p.modulation.settings.length=390;
  p=physicalPresetFromUnknown(p);
  expect([390,406,422,438,454,486].map(i=>p.modulation.settings[i])).toEqual([0,32768,0,22937,0,32768]);
  for(let id=44;id<=50;id++){
    p=parameterPatch(p,id,30000+id);
    for(let src=0;src<physicalSourceCount;src++){
      const cell=712+(id-44)*13+src;
      expect(cellOf(id,src)).toBe(cell);
      p=routePatch(p,id,src,2*cell,src===6||src===12?Range.Bipolar:0);
    }
  }
  p=physicalPresetFromUnknown(p);
  expect(playingDepth(p,44,0)).toBe(0);
  expect(playingDepth(p,48,12)).toBe(1552);
  expect(playingDepth(p,49,12)).toBe(1578);
  p.modulation.settings[174]=4;
  for(let id=44;id<=50;id++){
    expect(p.modulation.settings[390+(id-44)*16]).toBe(30000+id);
    expect(routeRange(p,id,6)).toBe(Range.Bipolar);
    for(let src=0;src<physicalSourceCount;src++)expect(playingDepth(p,id,src)).toBe(2*cellOf(id,src));
  }
});

it('shows a saved Touch fraction on Position and moves off it with the knob',()=>{
  let p=plain();
  for(let node=0;node<7;node++){
    p.modulation.settings[173]=node;
    expect(2+6*detailBase(p,49)/65535).toBeCloseTo(2+node,3);
  }
  const before=p.modulation.settings;
  p=parameterPatch(p,49,20000);
  expect(p.modulation.settings[173]).toBe(7);
  expect(detailBase(p,49)).toBe(20000);
  expect(before[173]).toBe(6);
});
