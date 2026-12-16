import {useSyncExternalStore} from 'react';
import {Autosave,writeStoredText} from '../../editor/autosave.ts';
import {S,performanceWords,publishPerformance,publishPerformanceVelocity,type PerformanceConfig} from './performanceSchema.ts';
import type {PhysicalVelocityEngine} from './schema.ts';
import {decodeJi,defaultJi,jiBytesLength,sameJi,validateJi,type JiSettings} from './jiSettings.mjs';
/** Dynamic JI as the HexBoard reports it. The sound's settings also live here
 * without a board, for the sound in the editor; the rest is the board's. */
export interface JiState {on:boolean;own:boolean;/** What Auto glide is for the playing sound. */autoGlideMs:number;/** The sound's settings that differ from its stored ones. */changes:number;
 sound:JiSettings;mine:JiSettings;/** A prime limit, or 128 + one of the tuning's tables. */ratios:number;tuning:string;tables:string[]}
export const jiMovements=['Choir','Settle','Attack only'];
export const jiDrifts=['Free','Gentle','Medium','Strong','Reset in silence'];
export const jiLeaders=['Whole chord','Lowest note','First note'];
export const jiSourceNames=['Joystick','X tilt','Y tilt','Expression'];
export const ratioLimits=[3,5,7,11,13],ratioTable=128;
export const ratioName=(choice:number,tables:readonly string[])=>choice>=ratioTable?tables[choice-ratioTable]??'Table':`${choice}-limit`;
export type JiEdit={switch:boolean}|{own:boolean}|{sound:JiSettings}|{mine:JiSettings}|{ratios:number}|{undo:true}|{arrive:JiSettings};
export const jiInUse=(state:JiState)=>state.own?state.mine:state.sound;
/** The state an edit leads to, shown until the HexBoard answers with its own. */
export function applyJiEdit(state:JiState,edit:JiEdit):JiState{
 if('switch' in edit)return {...state,on:edit.switch};
 if('own' in edit)return {...state,own:edit.own};
 if('sound' in edit)return {...state,sound:edit.sound};
 if('mine' in edit)return {...state,mine:edit.mine};
 if('ratios' in edit)return {...state,ratios:edit.ratios};
 if('arrive' in edit)return {...state,sound:edit.arrive,changes:0};
 return state;
}
export function decodeJiState(p:number[]):JiState{
 const bad=()=>Error('Invalid Dynamic JI response.');
 const set=2*jiBytesLength;if(p.length<9+2*set||p[0]!==17||p[1]!==2||p[2]>3)throw bad();
 const settings=(at:number)=>decodeJi(Uint8Array.from({length:jiBytesLength},(_,i)=>{if(p[at+2*i]>1)throw bad();return p[at+2*i]*128+p[at+2*i+1];}));
 let at=6+2*set;const ratios=p[at]*128+p[at+1],count=p[at+2];at+=3;
 const text=()=>{const length=p[at++];if(length===undefined||at+length>p.length)throw bad();const value=String.fromCharCode(...p.slice(at,at+length));at+=length;return value;};
 const tuning=text(),tables=Array.from({length:count},text);
 if(at!==p.length||!(ratioLimits.includes(ratios)||ratios>=ratioTable&&ratios<ratioTable+count))throw bad();
 return {on:!!(p[2]&1),own:!!(p[2]&2),autoGlideMs:p[3]*128+p[4],changes:p[5],sound:settings(6),mine:settings(6+set),ratios,tuning,tables};
}
const storage='hexboard.dynamicJi.v1';
const fresh=():JiState=>({on:false,own:false,autoGlideMs:100,changes:0,sound:defaultJi(),mine:defaultJi(),ratios:5,tuning:'',tables:[]});
let snapshot=fresh();try{const raw=localStorage.getItem(storage);if(raw)snapshot={...snapshot,sound:validateJi(JSON.parse(raw))};}catch{/* Starts at the defaults. */}
const listeners=new Set<()=>void>(),writes=new Autosave();
const subscribe=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);if(!listeners.size)void writes.flush().catch(()=>{});};};
export function publishJi(next:JiState){
 if(JSON.stringify(next)===JSON.stringify(snapshot))return;
 const sound=!sameJi(next.sound,snapshot.sound);snapshot=next;
 if(sound)writes.schedule(()=>{try{writeStoredText(localStorage,storage,JSON.stringify(snapshot.sound));}catch{/* Saving the sound keeps it. */}});
 listeners.forEach(listener=>listener());
}
/** Without a board only the sound's settings can change: the rest is the board's. */
export function publishJiSound(sound:JiSettings){publishJi({...fresh(),sound:validateJi(sound)});}
/** A whole sound's playing settings. The Performance row owns sending them to the board, so a sound opened
 * elsewhere (the sampler's editor) goes through it. */
export interface PlayingSettings {performance:PerformanceConfig;velocityEngine:PhysicalVelocityEngine;dynamicJi:JiSettings}
/** Word 16 once held Follow preset velocity and is unused: sounds may carry either value. */
export const samePlaying=(a:PlayingSettings,b:PlayingSettings)=>a.velocityEngine===b.velocityEngine&&sameJi(a.dynamicJi,b.dynamicJi)&&
 JSON.stringify(performanceWords(a.performance).filter((_,i)=>i!==S.formerFollow))===JSON.stringify(performanceWords(b.performance).filter((_,i)=>i!==S.formerFollow));
let playingEditor:((next:PlayingSettings)=>void)|undefined;
export function setPlayingEditor(handler?:(next:PlayingSettings)=>void){playingEditor=handler;}
export function recallPlaying(next:PlayingSettings){
 if(playingEditor)playingEditor(next);
 else{publishPerformance(next.performance);publishPerformanceVelocity(next.velocityEngine);publishJiSound(next.dynamicJi);}
}
export function useJi(){return useSyncExternalStore(subscribe,()=>snapshot,()=>snapshot);}
