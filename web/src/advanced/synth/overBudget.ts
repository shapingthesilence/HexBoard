import {useEffect,useRef,useState} from 'react';
import {dspLimitUs,physicalCost,wavetableCost} from './dspBudget.ts';
import {isWavetablePreset,type SoundPreset} from './presetLibrary.ts';

/** What a sound needs, in percent of the DSP budget. Rounded up, so a sound just past the limit never reads 100%. */
export const budgetPercent=(us:number)=>Math.ceil(us/dspLimitUs*100);
export const soundCost=(sound:SoundPreset)=>isWavetablePreset(sound)?wavetableCost(sound):physicalCost(sound);
export const overBudget=(sound:SoundPreset)=>!soundCost(sound).fits;
export const silentText=(name:string,us:number)=>`Not playing: “${name.trim()||'Untitled'}” needs ${budgetPercent(us)}% of the DSP budget. Turn down effects, Drive or modulation. It plays as soon as it fits.`;

/** A sound past the DSP budget can be open in the editor while the board stays
 * silent. Its edits are not sent. Once an edit brings it within the budget,
 * `play` loads it and starts the synth; a load that fails waits for the next edit. */
export function useSilentSound(sound:SoundPreset,fits:boolean,busy:boolean,play:()=>Promise<boolean>){
  const [on,setOn]=useState(false),now=useRef(false),tried=useRef<SoundPreset|undefined>(undefined),latest=useRef(play);latest.current=play;
  const set=(value:boolean)=>{now.current=value;tried.current=undefined;setOn(value);};
  useEffect(()=>{
    if(!on||!fits||busy||tried.current===sound)return;
    // A knob still being turned should not load the sound under the player's hand.
    const timer=setTimeout(()=>{tried.current=sound;void latest.current().then(ok=>{if(ok)set(false);});},400);
    return()=>clearTimeout(timer);
  },[on,fits,busy,sound]);
  return {on,now,set};
}
