// What a modulation connection is and how it reads its source, the same for
// Wavetable's routes, Physical Strings' depths and the FX rack. Mirrors
// src/synth/modulation.h in HexBoard Advanced. Source ids here are
// Wavetable's; Physical Strings and the rack number theirs as they were added.
export const sourceNames = ['Velocity', 'Pressure', 'Release', 'X tilt', 'Y tilt', 'Env 1', 'LFO 1', 'Env 2', 'LFO 2', 'Joystick', 'Expression', '', 'Mod Spring', 'Key tracking'] as const;
export const sourcePalette = ['#efb86b', '#5cdac6', '#b29aff', '#70b8ff', '#ef8eb8', '#f3cf6e', '#91aaff', '#ff9f73', '#62d6ec', '#f39cce', '#a7dc82', '', '#e9e2a6', '#f3aba1'];
// Storage order differs between engines. Present both in LunaWave order.
export const physicalIds=[0,1,2,3,4,5,6,9,10,12,7,8,13];
export const fromPhysical=(id:number)=>physicalIds[id]??-1;
export const physicalOrder=physicalIds.map((_,i)=>i).sort((a,b)=>fromPhysical(a)-fromPhysical(b));
/** Which way a connection reads its source: as it comes (an LFO follows its own switch), both ways, or up only. */
export const Range={Source:0,Bipolar:1,Unipolar:2} as const;
export const rangeCount=3;
/** Sources a connection may give a range: those that rise from nothing, and the LFOs. Tilt has its own setting for the whole sound. */
export const ranged=(source:number)=>[0,1,2,5,6,7,8,10,13].includes(source);
/** 0 or 1 for an LFO, else -1. */
export const lfoBank=(source:number)=>source===6?0:source===8?1:-1;
/** The ranges offered: an LFO can follow its switch; for the rest Unipolar is the source as it comes. */
export function rangeChoices(source:number):{value:number;label:string}[]{
  if(!ranged(source))return [];
  return lfoBank(source)>=0?[{value:Range.Source,label:'As LFO'},{value:Range.Bipolar,label:'Bipolar'},{value:Range.Unipolar,label:'Unipolar'}]
    :[{value:Range.Source,label:'Unipolar'},{value:Range.Bipolar,label:'Bipolar'}];
}
/** A range as the menus show it: Unipolar means nothing more than the default for a source that already rises from nothing. */
export const shownRange=(source:number,range:number)=>lfoBank(source)<0&&range===Range.Unipolar?Range.Source:range;
/** The range a connection keeps when another source takes it over. */
export const keptRange=(source:number,range:number)=>ranged(source)?shownRange(source,range):Range.Source;

// A stored depth (Physical Strings, the rack): signed, +-65536, with the range
// above the depth's bits. A word without one is the depth alone, as every
// sound saved before ranges holds it, and 0 is no connection.
const step=1<<18,limit=65536;
export const wordRange=(word:number)=>Math.floor((word+step/2)/step);
export const wordDepth=(word:number)=>word-wordRange(word)*step;
export const depthWord=(depth:number,range=0)=>depth?depth+range*step:0;
/** source is Wavetable's id (see fromPhysical). */
export function validWord(word:number,source:number){
  if(!Number.isInteger(word)||word<-limit||word>(rangeCount-1)*step+limit)return false;
  const depth=wordDepth(word),range=wordRange(word);
  return Math.abs(depth)<=limit&&(!range||(depth!==0&&ranged(source)));
}

/** What an LFO needs beyond its value: its own switch, and its delay and fade so far (0..1). */
export interface LfoState {unipolar:boolean;level:number}
/** Whether a connection swings its control both ways. natural: whether its source does as it comes. */
export const swings=(range:number,natural:boolean)=>range===Range.Source?natural:range===Range.Bipolar;
/** A source in a connection's range, through its curve (a function of 0..1) if it has one. */
export function readSource(value:number,source:number,range=0,lfo?:LfoState,curve?:(x:number)=>number){
  const shaped=(v:number)=>{if(!curve)return v;const y=curve(Math.min(Math.abs(v),1));return v<0?-y:y;};
  if(!range)return shaped(value);
  if(lfoBank(source)>=0){
    const level=lfo?.level??1;
    if((range===Range.Unipolar)===!!lfo?.unipolar)return shaped(value);
    return shaped(range===Range.Unipolar?.5*(level+value):2*value-level);
  }
  const y=shaped(value);return range===Range.Bipolar?2*y-1:y;
}
