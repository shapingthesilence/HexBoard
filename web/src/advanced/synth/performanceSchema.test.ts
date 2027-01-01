import {describe,it,expect,vi} from 'vitest';
import {createElement} from 'react';import{renderToStaticMarkup}from'react-dom/server';
import {defaultPerformance,validatePerformance,performanceWords,performanceFromWords,euclidean,S,publishPerformance,publishPerformanceState,subscribePerformance,usePerformance,usePerformanceTempo,type PerformanceConfig} from './performanceSchema.ts';
import{PerformanceRow}from'./PerformanceRow.tsx';import{ArpeggiatorEditor}from'./ArpeggiatorEditor.tsx';
import{PhysicalSynthClient}from'./client.ts';
import{decodePresetSyncFrame,encodeDefaultPresetSyncFrame,encodeU21,encodeU14}from'../../protocol/index.ts';
import type{MidiTransport,MidiMessageListener}from'../../midi/types.ts';
describe('global performance',()=>{
 it('keeps unchanged device polls out of storage and editor subscriptions while publishing clock changes',async()=>{
  vi.useFakeTimers();const write=vi.fn();vi.stubGlobal('localStorage',{getItem:()=>null,setItem:write});publishPerformance(defaultPerformance());await vi.advanceTimersByTimeAsync(400);write.mockClear();
  const notify=vi.fn(),unsubscribe=subscribePerformance(notify);
  let current:PerformanceConfig|undefined,tempo=0;
  function Read(){current=usePerformance();tempo=usePerformanceTempo();return null;}
  const read=()=>renderToStaticMarkup(createElement(Read));read();const original=current;
  const config=defaultPerformance(),state={config,step:0,notes:0,running:false,limited:false,external:false,bpm10:1200,skipped:0,full:0};
  try{
   for(let i=0;i<1000;++i)publishPerformanceState({...state,step:i%32});
   read();expect(current).toBe(original);expect(notify).not.toHaveBeenCalled();expect(write).not.toHaveBeenCalled();
   // While the board follows a MIDI clock, the tempo is the clock's; a sound's former clock word does not matter.
   publishPerformanceState({...state,external:true,bpm10:1310});read();await vi.advanceTimersByTimeAsync(400);
   expect(tempo).toBe(1310);expect(current).toBe(original);expect(write).not.toHaveBeenCalled();expect(notify).toHaveBeenCalledTimes(1);
   publishPerformanceState({...state,external:true,bpm10:1320});read();
   expect(current).toBe(original);expect(tempo).toBe(1320);expect(notify).toHaveBeenCalledTimes(2);
   config.steps[5].probability=42;publishPerformanceState({...state,external:true,bpm10:1320});read();await vi.advanceTimersByTimeAsync(400);
   expect(current?.steps[5].probability).toBe(42);expect(tempo).toBe(1320);expect(write).toHaveBeenCalledTimes(1);
   config.values[S.formerClock]=1;publishPerformanceState({...state,bpm10:1200});read();expect(tempo).toBe(1200);
   const bad=structuredClone(config);bad.values[S.bpm10]=1;expect(()=>publishPerformance(bad)).toThrow();read();expect(current?.values[S.bpm10]).toBe(1200);
  }finally{publishPerformance(defaultPerformance());unsubscribe();await vi.advanceTimersByTimeAsync(400);vi.unstubAllGlobals();vi.useRealTimers();}
 });
 it('starts disabled at 120 BPM',()=>{const p=defaultPerformance();expect(p.values[S.enabled]).toBe(0);expect(p.values[S.bpm10]).toBe(1200);expect(p.values[S.formerFollow]).toBe(0);expect(p.values[S.volumeSync]).toBe(1);expect(p.steps).toHaveLength(32);});
 it('round trips every step and rejects unknown bits or out-of-range settings',()=>{const p=defaultPerformance();p.steps[3]={on:true,tie:false,velocity:127,probability:42,ratchets:4};p.steps[5]={on:true,tie:true,velocity:80,probability:100,ratchets:1};expect(performanceFromWords(performanceWords(p))).toEqual(p);const words=performanceWords(p);words[24]|=1<<20;expect(()=>performanceFromWords(words)).toThrow();for(const [i,value]of[[S.bpm10,399],[S.bpm10,2401],[S.length,33],[S.gate,0],[S.range,5]]){const copy=structuredClone(p);copy.values[i]=value;expect(()=>validatePerformance(copy)).toThrow();}p.steps[0].tie=true;p.steps[0].ratchets=2;expect(()=>validatePerformance(p)).toThrow();});
 it('generates an exact number of evenly spaced hits and rotates them',()=>{const p=defaultPerformance();expect(euclidean(p.steps,16,5,0).slice(0,16).filter(s=>s.on)).toHaveLength(5);const rotated=euclidean(p.steps,16,5,1);expect(rotated[1].on).toBe(true);expect(euclidean(p.steps,16,0,0).slice(0,16).every(s=>!s.on)).toBe(true);expect(euclidean(p.steps,16,16,0).slice(0,16).every(s=>s.on)).toBe(true);});
 it('keeps the row compact and makes editing distinct from enabling playback',()=>{const html=renderToStaticMarkup(createElement(PerformanceRow,{}));expect(html).toContain('aria-label="Performance"');expect(html).toContain('aria-label="Velocity engine"');expect(html).toContain('title="Measures how fast the key travels between two depths. Even, dependable dynamics for most playing.">Threshold Strike');expect(html).toContain('aria-label="Enable arpeggiator"');expect(html).toContain('aria-haspopup="dialog"');expect(html).toContain('aria-label="Performance BPM"');expect(html).not.toContain('role="dialog"');});
 it('offers a labeled modal with keyboard tabs, pattern preview, and explicit persistence',()=>{const noop=()=>{};const html=renderToStaticMarkup(createElement(ArpeggiatorEditor,{config:defaultPerformance(),disabled:false,onChange:noop,onClose:noop,onClear:noop,onSave:noop,saved:false,connected:true,error:''}));expect(html).toContain('aria-modal="true"');expect(html).toContain('role="tablist"');expect(html).toContain('Pattern');expect(html).toContain('Behavior');expect(html).toContain('Pattern preview');expect(html).toContain('Save to instrument');expect(html).toContain('Close arpeggiator');});
 it('uses one atomic bounded protocol message and validates readback',async()=>{
  const listeners=new Set<MidiMessageListener>();let operation=0;let config=defaultPerformance();
  const transport:MidiTransport={label:'test', connected: true,subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},async send(bytes){const f=decodePresetSyncFrame(bytes);operation=f.payload[1];if(operation===42){config=performanceFromWords(Array.from({length:56},(_,i)=>f.payload.slice(2+i*3,5+i*3).reduce((a,b)=>a*128+b,0)));}const data=[17,1,3,4,1,0,0,...encodeU14(1200),...encodeU21(0),...encodeU14(0),...performanceWords(config).flatMap(encodeU21)];listeners.forEach(fn=>fn(Uint8Array.from(encodeDefaultPresetSyncFrame(0x3f,f.transactionId,data))));}};
  const client=new PhysicalSynthClient(transport);try{const read=await client.performance();expect(operation).toBe(41);expect(read.step).toBe(3);expect(read.config).toEqual(config);config.values[S.enabled]=1;expect((await client.performance(config)).config.values[S.enabled]).toBe(1);expect(operation).toBe(42);await client.clearArpeggio();expect(operation).toBe(43);await client.savePerformance();expect(operation).toBe(44);}finally{client.close();}
 });
});
