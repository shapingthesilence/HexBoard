import {physicalIds} from "./modulation.ts";
import {pairAM,pairWidth,coarseTarget,keyTarget,keySource} from './modSpring.ts';
import {curveAt} from './envelopeCurve.ts';
import {fromPhysical,readSource} from './modulation.ts';
import type {WavetableModifier} from './wavetableSchema.ts';

// Mirrors physical_matrix.h. Addresses survive reordering and include Pitch.
// The rack's first twenty targets keep the cells released sounds address;
// targets added since (the Delay's three) have theirs after everything else.
const firstRackCells=20*7,laterRackCells=3*7;
export const rackStart=34*12, coarseStart=rackStart+firstRackCells, matrixWords=196, assignmentCount=48, curvesAt=96;
const keyStart=coarseStart+120,extraStart=keyStart+pairAM;
export const moreRackStart=extraStart+(pairWidth-pairAM+1)*physicalIds.length,rackCellCount=firstRackCells+laterRackCells;
/** Whether a cell is a rack connection, its place among the rack's connections (target × sources + source), and the cell at a place. */
export const rackCell=(cell:number)=>(cell>=rackStart&&cell<coarseStart)||(cell>=moreRackStart&&cell<moreRackStart+laterRackCells);
export const rackIndex=(cell:number)=>cell<coarseStart?cell-rackStart:firstRackCells+cell-moreRackStart;
export const rackCellAt=(index:number)=>index<firstRackCells?rackStart+index:moreRackStart+index-firstRackCells;
const extraCell=(cell:number)=>cell-extraStart;
export const voiceTarget=(cell:number)=>cell>=extraStart?pairAM+Math.floor(extraCell(cell)/physicalIds.length):cell>=keyStart?cell-keyStart:cell>=coarseStart?coarseTarget+Math.floor((cell-coarseStart)/12):Math.floor(cell/12);
export const voiceSource=(cell:number)=>cell>=extraStart?extraCell(cell)%physicalIds.length:cell>=keyStart?keySource:(cell>=coarseStart?cell-coarseStart:cell)%12;
const invalidCell=(cell:number)=>cell>=moreRackStart?!rackCell(cell):cell>=extraStart?voiceTarget(cell)>pairWidth:cell>=keyStart&&!keyTarget(cell-keyStart);
export const cellOf=(id:number,source:number)=>(id>=pairAM)?extraStart+(id-pairAM)*physicalIds.length+source:source===keySource?keyStart+id:(id>=coarseTarget?coarseStart+12*(id-coarseTarget):id*12)+source;
export const physicalIndex=(source:number)=>physicalIds.indexOf(source);
export function validateMatrix(input:unknown,fxSources:number[],fxTargets:number[]):number[]|undefined{
  if(input===undefined)return;
  const fail=()=>{throw Error('Invalid SkyBow matrix.')};
  if(!Array.isArray(input)||input.length!==matrixWords||input.some(x=>!Number.isInteger(x)||x<0||x>65535))return fail();
  if(!input.some(Boolean))return;
  const cells=new Set<number>();
  for(const v of input.slice(0,assignmentCount))if(v){
    const cell=v&1023;
    if(rackCell(cell)||invalidCell(cell)||!(v>>10)||(v>>10)>4||cells.has(cell))fail();
    cells.add(cell);
  }
  for(let i=assignmentCount;i<curvesAt;i+=3){
    const cell=input[i]-1,source=input[i+1]&15;
    if(cell<0?(input[i+1]||input[i+2]):(source>=physicalIds.length||(input[i+1]>>4)>4||input[i+2]===32768||
      invalidCell(cell)||
      (cell>=coarseStart+60&&cell<coarseStart+108&&!fxSources.includes(source))||
      (rackCell(cell)&&fxTargets[Math.floor(rackIndex(cell)/fxSources.length)]!==32&&!fxSources.includes(source))))fail();
  }
  for(let i=curvesAt;i<matrixWords;i+=25)if(!(input[i]&15)||(input[i]&15)>8)fail();
  return [...input];
}
export function routeCurve(words:number[],cell:number){
  for(let i=0;i<assignmentCount;i++)if(words[i]&&(words[i]&1023)===cell)return words[i]>>10;
  return 0;
}
export function matrixModifiers(words:number[]):WavetableModifier[]{
  return Array.from({length:16},(_,k)=>{
    const i=assignmentCount+k*3;
    return {route:words[i]-1,source:words[i]?fromPhysical(words[i+1]&15):11,curve:words[i+1]>>4,depth:words[i+2]<<16>>16};
  });
}
export function writeModifier(words:number[],index:number,m:WavetableModifier){
  const next=[...words];
  next.splice(assignmentCount+3*index,3,...(m.source===11?[0,0,0]:[m.route+1,physicalIndex(m.source)|(m.curve<<4),m.depth&65535]));
  return next;
}
export function moveCell(words:number[],cell:number,to?:number){
  const next=[...words];
  for(let i=0;i<assignmentCount;i++)if(next[i]&&(next[i]&1023)===cell)next[i]=to===undefined?0:(next[i]&~1023)|to;
  for(let i=assignmentCount;i<curvesAt;i+=3)if(next[i]===cell+1){
    if(to===undefined)next.fill(0,i,i+3);else next[i]=to+1;
  }
  return next;
}
export const curveReader=(words:number[],n:number)=>n?(x:number)=>curveAt(words,x,curvesAt+25*(n-1)):undefined;
export function connectionScale(words:number[]|undefined,cell:number,values:readonly number[]){
  let scale=1;
  if(words)for(let i=assignmentCount;i<curvesAt;i+=3)if(words[i]===cell+1){
    const source=words[i+1]&15,depth=(words[i+2]<<16>>16)/32767;
    const c=readSource(values[source]??0,fromPhysical(source),0,undefined,curveReader(words,words[i+1]>>4));
    scale*=1+depth*(c-(depth>0?1:0));
  }
  return scale;
}
