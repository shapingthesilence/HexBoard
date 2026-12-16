import {describe,expect,it} from 'vitest';
import {stepIndex,stepLists} from './soundStepper.ts';

const all={browser:true,device:true};
const keys=['a','b','c','d'];
describe('moving to another sound from the editor bar',()=>{
 it('steps both ways and wraps round',()=>{
  expect(stepIndex(keys,0,'next',new Set())).toBe(1);
  expect(stepIndex(keys,3,'next',new Set())).toBe(0);
  expect(stepIndex(keys,2,'previous',new Set())).toBe(1);
  expect(stepIndex(keys,0,'previous',new Set())).toBe(3);
 });
 it('enters at an end from a sound the list does not hold',()=>{
  expect(stepIndex(keys,-1,'next',new Set())).toBe(0);
  expect(stepIndex(keys,-1,'previous',new Set())).toBe(3);
  expect(stepIndex(['a'],-1,'shuffle',new Set())).toBe(0);
 });
 it('has nowhere to go from an only sound or an empty list',()=>{
  for(const way of ['next','previous','shuffle'] as const){
   expect(stepIndex(['a'],0,way,new Set())).toBeUndefined();
   expect(stepIndex([],-1,way,new Set())).toBeUndefined();
  }
 });
 it('shuffles through every sound before repeating, and never repeats the open one',()=>{
  for(const random of [()=>0,()=>.5,()=>.999999,()=>1]){
   const heard=new Set<string>(),played=[0];
   for(let i=0;i<40;++i){const to=stepIndex(keys,played[played.length-1],'shuffle',heard,random)!;expect(to).not.toBe(played[played.length-1]);played.push(to);}
   expect(new Set(played.slice(0,4)).size).toBe(4);
  }
 });
 it('stays in the list the sound was loaded from, even once saved elsewhere',()=>{
  expect(stepLists({list:'factory',browser:'x',device:{}},all)[0]).toBe('factory');
  expect(stepLists({list:'browser',browser:'x',device:{}},all)[0]).toBe('browser');
 });
 it('goes to the factory sounds with nothing saved',()=>{expect(stepLists({},{browser:false,device:false})).toEqual(['factory']);});
 it('uses the HexBoard only while it is connected',()=>{
  expect(stepLists({list:'device',device:{}},{browser:true,device:false})).toEqual(['browser','factory']);
  expect(stepLists({},all)).toEqual(['device','browser','factory']);
  expect(stepLists({browser:'x'},all)[0]).toBe('browser');
 });
});
