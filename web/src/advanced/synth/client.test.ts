import {pairPan,pairWidth} from './modSpring.ts';
import {pitchTarget,pitchWords,ratioWord} from "./modSpring.ts";
import {routePatch,routeDepth} from "./physicalRoutes.ts";
import {DevicePresetLibrary,deviceFolderProblem,deviceEngineBase} from './DevicePresetLibrary.tsx';
import {SynthRequestCancelledError,synthErrorMessage} from "./requestError.ts";
import {SynthProgress} from './SynthProgress.tsx';
import type {SynthProgress as Progress} from './progress.ts';
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { encodeDefaultPresetSyncFrame, decodePresetSyncFrame, encodeU14, encodeU21 } from "../../protocol/index.ts";
import type { MidiMessageListener, MidiTransport } from "../../midi/types.ts";
import { PhysicalSynthClient, decodePhysicalState, decodePhysicalExpression, decodeMotion, decodeModulation, meterValue, packWords16, unpackWords16 } from "./client.ts";
import { physicalSources, roomFxSchema, fxRouteCount, initialPreset, factoryPhysicalPresets, physicalPresetFromUnknown, encodeLogPitchHz, effectiveParameters, releaseSeconds, defaultModulation, validateModulation, defaultFx, validateFx, bowKind, exciterKind, exciterNames, exciterValues, physicalParameters } from "./schema.ts";
import { PhysicalSynthEditor } from "./PhysicalSynthEditor.tsx";

function payload() { return [17, 1, 2, ...encodeU21(131072), ...initialPreset.parameters.flatMap(encodeU21), ...initialPreset.routes.flatMap(v => encodeU21(v + 65536)), initialPreset.velocityEngine]; }
class Transport implements MidiTransport {
  label = "Advanced test";
  connected = true;
  listeners = new Set<MidiMessageListener>();
  sent: number[][] = [];
  tableAudioActive=false;tableCandidate=false;samplerBytes=0;samplerReceived=0;badSamplerOffset=false;respond = true;state = 1;sampleLoop:number[]|undefined;sampleReplyLength?:number;catalogReplies?:number[][];
  modulation=defaultModulation();
  // A board on firmware up to 1.0.7: the rack as schema 22 had it, and today's write refused.
  legacyFx=false;
  /** Firmware 1.0.8: the Delay's layout under tag 23, and no mode past Ping-pong. */
  delayOnlyFx=false;
  /** Firmware 1.0.9 and 1.0.10: the same layout under tag 24, with Ping-pong off or full. */
  sidesFx=false;
  instrument=2;samplerSource=encodeU14(0);samplerSession?:number;
  /** Requests during which a sampler start stays pending: the board says "loading" and refuses progress reads (firmware 1.0.12). */
  pendingStart=0;refusedReads=0;
  /** Requests the board refuses, by operation and first data byte. */
  folders=false;
  refuses=(_operation:number,_data:number[])=>false;
  async send(bytes: ArrayLike<number>) {
    this.sent.push(Array.from(bytes));
    const frame = decodePresetSyncFrame(bytes);
    if(this.refuses(frame.payload[1],frame.payload.slice(2))){queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(7,frame.transactionId,[0x34,3+4])))));return;}
    if(frame.payload[1]===76||frame.payload[1]===77){if(frame.payload[1]===76){if(this.tableAudioActive)throw Error('Audio is still rendering');this.tableCandidate=false;}else{this.tableAudioActive=false;if(this.tableCandidate)throw Error('An incomplete table is still staged');}const reply=frame.payload[1]===77?[17,...frame.payload.slice(2)]:[17,0,0,0,0,0];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x4d,frame.transactionId,reply)))));return;}

    if(frame.payload[1]===1){this.state=this.pendingStart?2:1;this.instrument=frame.payload[2];if(frame.payload.length===5)this.samplerSource=frame.payload.slice(3);}
    else if(this.state===2&&frame.payload[1]===0&&--this.pendingStart<=0)this.state=1;
    if(frame.payload[1]===63&&this.state===2){++this.refusedReads;queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(7,frame.transactionId,[0x34,8])))));return;}
    if(frame.payload[1]===2)this.state=0;
    if(frame.payload[1]===63){const reply=[17,2,16,0,1,0,1,0,0,0,0,1,0,0,0,0,1,0,...(frame.payload[2]?this.samplerSource:[]),...(frame.payload[2]===2&&this.samplerSession!==undefined?encodeU21(this.samplerSession):[])];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x47,frame.transactionId,reply)))));return;}
    if(frame.payload[1]===64){const reply=[17,...frame.payload.slice(2,4),4,...Array(288).fill(0)];if(this.folders){reply[5]=65;reply[4+32*2+3]=2;}queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x48,frame.transactionId,reply)))));return;}
    if(frame.payload[1]===69){const bytes=frame.payload[2]?frame.payload.slice(3,259):Array(256).fill(0);queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x4a,frame.transactionId,[17,...bytes])))));return;}
    if(frame.payload[1]>=65&&frame.payload[1]<=67){const op=frame.payload[1],n=(p:number[])=>p.reduce((x,y)=>x*128+y,0),encoded=(x:number)=>Array.from({length:5},(_,i)=>Math.floor(x/128**(4-i))%128);if(op===65){const at=5+frame.payload[3]+frame.payload[4];this.samplerBytes=n(frame.payload.slice(at,at+5));this.samplerReceived=0;}if(op===66)this.samplerReceived=frame.payload[2]===16?n(frame.payload.slice(3,8))+n(frame.payload.slice(8,10)):n(frame.payload.slice(2,7))+n(frame.payload.slice(7,9));const received=op===67?this.samplerBytes:this.samplerReceived+(this.badSamplerOffset?1:0);queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x49,frame.transactionId,[17,...encoded(received)])))));return;}
    if(frame.payload[1]===28){queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x35,frame.transactionId,[17,this.state,...payload().slice(2)])))));return;}
    if(frame.payload[1]>=46&&frame.payload[1]<=51){queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x35,frame.transactionId,[17,this.state,...payload().slice(2)])))));return;}
    if(frame.payload[1]===52){const values=frame.payload.length===11?frame.payload.slice(2):[1,2,0,...encodeU21(0),...encodeU21(4095)];const reply=[17,...values,...encodeU21(1000),...encodeU21(2000),1,0,1,...encodeU21(32768),...encodeU21(0)];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x40,frame.transactionId,reply)))));return;}
    if(frame.payload[1]>=53&&frame.payload[1]<=55){const reply=[17,...(frame.payload[1]===53?frame.payload.slice(2):Array(66).fill(65536).flatMap(encodeU21))];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x41,frame.transactionId,reply)))));return;}
    if(frame.payload[1]===61||frame.payload[1]===62){queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x45,frame.transactionId,[17])))));return;}
    if((frame.payload[1]===57||frame.payload[1]===58)&&this.catalogReplies){const reply=this.catalogReplies.shift()!;queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x43,frame.transactionId,reply)))));return;}
    if(frame.payload[1]===57||frame.payload[1]===58){const phase=frame.payload[1]===58?1:2,reply=[17,2,phase,0,0,0,phase===1?0:2,phase===1?0:100,0,0,0,0,phase===1?0:1,...encodeU21(phase===1?0:100),...encodeU21(phase===1?0:400),2,0,...encodeU14(3072),32,...encodeU21(8000)];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x43,frame.transactionId,reply)))));return;}
    if(frame.payload[1]===59){const b=new Uint8Array(128);b[8]=frame.payload[2]>=24?7:5;b.set(new TextEncoder().encode('High ID sound'),12);const reply=[17,...frame.payload.slice(2,4),...Array.from(b).flatMap(v=>[v>>7,v&127])];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x44,frame.transactionId,reply)))));return;}
    if(frame.payload[1]===60){const b=new Uint8Array(48);new DataView(b.buffer).setUint32(0,0x80000000,true);b.set(new TextEncoder().encode('Glass'),4);const reply=[17,...frame.payload.slice(2,4),...Array.from({length:frame.payload[3]},()=>Array.from(b).flatMap(v=>[v>>7,v&127])).flat()];queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x46,frame.transactionId,reply)))));return;}
    const modulation=frame.payload[1]>=16;
    if(frame.payload[1]===17)this.modulation=decodeModulation([17,...frame.payload.slice(2)]);
    if(frame.payload[1]===18){const id=frame.payload[2]*128+frame.payload[3];this.modulation.settings[id]=decodeModulation([17,...this.modulation.settings.map((v,i)=>i===id?frame.payload.slice(4).reduce((a,b)=>a*128+b,0):v).flatMap(encodeU21),...this.modulation.routes.flatMap(v=>encodeU21(v+65536))]).settings[id];}
    if(frame.payload[1]===19)this.modulation.routes[frame.payload[2]*2+frame.payload[3]]=frame.payload.slice(4).reduce((a,b)=>a*128+b,0)-65536;
    const modResponse=[17,...this.modulation.settings.flatMap(encodeU21),...this.modulation.routes.flatMap(v=>encodeU21(v+65536))];
    const motion=frame.payload[1]>=12;
    const fx=frame.payload[1]>=10;
    const motionResponse=[17,1,1,...encodeU21(32767),...encodeU21(32767),...(frame.payload[1]===13?frame.payload.slice(2):Array(66).fill(65536).flatMap(encodeU21)),...encodeU21(32767)];
    if(frame.payload[1]===27)this.sampleLoop=frame.payload.slice(2);
    if(frame.payload[1]>=20){const sample=[17,0,...encodeU21(32768),...encodeU21(this.sampleLoop?1600:0),0,0,0,0,0,0,...encodeU21(65535),...(this.sampleLoop??[0,...encodeU21(0),...encodeU21(0),...encodeU21(0)])];const reply=this.sampleReplyLength===undefined?sample:Array.from({length:this.sampleReplyLength},(_,i)=>sample[i]??0);queueMicrotask(()=>this.listeners.forEach(l=>l(Uint8Array.from(encodeDefaultPresetSyncFrame(0x3b,frame.transactionId,reply)))));return;}
    if(this.legacyFx&&frame.payload[1]===11&&(frame.payload.length!==647||frame.payload[frame.payload.length-1]!==22)){for(const listener of this.listeners)listener(Uint8Array.from(encodeDefaultPresetSyncFrame(7,frame.transactionId,[0x34,2,0,0,0,0])));return;}
    if(this.delayOnlyFx&&frame.payload[1]===11&&(frame.payload[frame.payload.length-1]!==23||unpackWords16(frame.payload.slice(10,10+183),80)[15*4+1]>1)){for(const listener of this.listeners)listener(Uint8Array.from(encodeDefaultPresetSyncFrame(7,frame.transactionId,[0x34,2,0,0,0,0])));return;}
    if(this.sidesFx&&frame.payload[1]===11&&(frame.payload[frame.payload.length-1]!==24||unpackWords16(frame.payload.slice(10,10+183),80)[15*4+1]>2)){for(const listener of this.listeners)listener(Uint8Array.from(encodeDefaultPresetSyncFrame(7,frame.transactionId,[0x34,2,0,0,0,0])));return;}
    const response=frame.payload[1]===11?[frame.payload[frame.payload.length-1],...frame.payload.slice(2,-1)]:this.delayOnlyFx?[23,0,0,0,0,0,0,0,0,...packWords16([...defaultFx().values.flat(),...defaultFx().steps]),...Array(fxRouteCount).fill(65536).flatMap(encodeU21)]:this.legacyFx?[22,0,0,0,0,0,0,0,0,...defaultFx().values.slice(0,14).flat().flatMap(encodeU21),...defaultFx().steps.flatMap(encodeU21),...Array(140).fill(65536).flatMap(encodeU21)]:[this.sidesFx?24:roomFxSchema,0,0,0,0,0,0,0,0,...packWords16([...defaultFx().values.flat(),...defaultFx().steps]),...Array(fxRouteCount).fill(65536).flatMap(encodeU21)];
    if (this.respond) for (const listener of this.listeners) listener(Uint8Array.from(encodeDefaultPresetSyncFrame(modulation?0x39:motion?0x38:fx?0x37:0x35, frame.transactionId, modulation?modResponse:motion?motionResponse:fx?response:[17,this.state,this.instrument,...payload().slice(3)])));
  }
  subscribe(listener: MidiMessageListener) { this.listeners.add(listener); return () => this.listeners.delete(listener); }
}
describe("Advanced physical editor", () => {
  it.each([1025,8194,9217])('starts named sampler %s and reads its room settings on the live session',async id=>{
    const t=new Transport(),c=new PhysicalSynthClient(t);
    try{
      expect((await c.start(6,id)).instrument).toBe(6);
      expect(await c.playingSamplerSettings()).toHaveLength(128);
      expect(t.sent.map(decodePresetSyncFrame).map(f=>f.payload)).toEqual([
        [17,1,6,...encodeU14(id)],[17,63,1],[17,69,0],
      ]);
    }finally{c.close();}
  });
  it("attaches and edits the playing sampler without starting or stopping it", async () => {
    const t = new Transport(), client = new PhysicalSynthClient(t);
    t.instrument = 6;
    t.samplerSource = encodeU14(131);
    t.samplerSession = 8783;
    try {
      const live = await client.liveSamplerLoading();
      expect(live).toMatchObject({phase: 2, source: 131, session: 8783});
      expect(await client.playingSamplerSettings(live.session)).toHaveLength(128);
      await client.samplerParameter(22, 45, live.session);
      expect(t.sent.map(decodePresetSyncFrame).map(frame => frame.payload)).toEqual([
        [17, 63, 2], [17, 69, 0, ...encodeU21(8783)], [17, 46, 22, ...encodeU21(45), ...encodeU21(8783)],
      ]);
      await client.stopAndWait(live.session);
      await client.writeStoppedSamplerSettings(new Uint8Array(128), live.source);
      const frames = t.sent.map(decodePresetSyncFrame).map(frame => frame.payload);
      expect(frames[3]).toEqual([17, 2, ...encodeU21(8783)]);
      expect(frames.at(-1)?.slice(-2)).toEqual(encodeU14(131));
    } finally { client.close(); }
  });
  it('says why EmberTape has nothing to play, from reads alone',async()=>{
    const reason=async(refused:number[])=>{const t=new Transport(),c=new PhysicalSynthClient(t);t.refuses=operation=>refused.includes(operation);
      try{const found=await c.samplerProblem();expect(t.sent.map(decodePresetSyncFrame).every(f=>[0,2,64,69].includes(f.payload[1]))).toBe(true);return found;}finally{c.close();}};
    expect(await reason([])).toBe('start');expect(await reason([69])).toBe('sound');
    const t=new Transport(),c=new PhysicalSynthClient(t);t.refuses=operation=>operation===69;t.folders=true;try{expect(await c.samplerProblem()).toBe('choose');}finally{c.close();}
   expect(await reason([69,64])).toBe('card');
  });
  it('cancels a send, and gives back the sound that was playing',async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t);t.instrument=7;
    try{
      let sent=0;await expect(c.sending(()=>c.uploadSamplerNamed(new Uint8Array(8192),'Keys','Tape.hbs',done=>{sent=done;c.cancelTransfer();}))).rejects.toThrow('cancelled');
      expect(sent).toBe(1024);
      const operations=t.sent.map(decodePresetSyncFrame).map(f=>f.payload);
      expect(operations.some(p=>p[1]===50)).toBe(true);expect(operations.some(p=>p[1]===67)).toBe(false);
      expect(operations.filter(p=>p[1]===1).at(-1)?.slice(2)).toEqual([7]);
      // The next send starts afresh.
      await c.sending(()=>c.uploadSamplerNamed(new Uint8Array(2048),'Keys','Tape.hbs'));expect(t.samplerReceived).toBe(2048);
    }finally{c.close();}
  });
  it('refreshes SD names without stopping the active synth',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t);try{expect(await c.samplerLibrary(true,32)).toEqual([]);const frames=t.sent.map(decodePresetSyncFrame);expect(frames).toHaveLength(8);expect(frames.every(f=>f.payload[1]===64&&f.payload[4]===1)).toBe(true);expect(t.state).toBe(1);}finally{c.close();}});
  it('reads and writes a settings header while stopping only the music lease',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t);try{const header=await c.samplerSettings();expect(header).toHaveLength(128);header[62]=135;const readback=await c.samplerSettings(header);expect(readback[62]).toBe(135);expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===69).map(f=>f.payload[2])).toEqual([0,1]);expect(t.sent.map(decodePresetSyncFrame).some(f=>f.payload[1]===2)).toBe(true);}finally{c.close();}});
  it('plays a sound it has sent on a board that starts slowly',async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t),bytes=new Uint8Array(2048).fill(129);t.pendingStart=3;
    try{
      let reported=0;await c.uploadSamplerNamed(bytes,'Keys','Tape.hbs',done=>{reported=done;});const state=await c.start(6,34);
      expect(state.state).toBe('playing');expect(reported).toBe(2048);
      const ops=t.sent.map(decodePresetSyncFrame).map(f=>f.payload[1]);
      expect(ops.filter(op=>op===66)).toHaveLength(8); // 256 bytes a block.
      expect(ops.indexOf(67)).toBeLessThan(ops.lastIndexOf(1));
      expect(t.refusedReads).toBeGreaterThan(0); // Refused while pending, and not taken for a failed load.
      expect(decodePresetSyncFrame(t.sent.filter(f=>decodePresetSyncFrame(f).payload[1]===1).at(-1)!).payload.slice(2)).toEqual([6,0,34]);
    }finally{c.close();}
  });
  it('renames and removes named sounds, and takes a refusal as an answer',async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t),text=(value:string)=>Array.from(value,x=>x.charCodeAt(0));
    try{
      t.refuses=operation=>operation===68;expect(await c.renameSampler('Keys','A.hbs','B.hbs')).toBe(false);
      expect(decodePresetSyncFrame(t.sent.at(-1)!).payload.slice(1)).toEqual([68,0,4,5,4,5,...text('KeysA.hbsKeysB.hbs')]);
      c.setAssetMedium('flash');expect(await c.removeSampler('Keys','A.hbs')).toBe(false);
      expect(decodePresetSyncFrame(t.sent.at(-1)!).payload.slice(1)).toEqual([68,5,4,5,0,0,...text('KeysA.hbs')]);
    }finally{c.close();}
  });
  it('sends paged sampler banks to internal flash',async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t),bytes=new Uint8Array(8192);
    new DataView(bytes.buffer).setUint16(18,1,true);
    c.setAssetMedium('flash');
    try{
      await c.uploadSamplerNamed(bytes,'Keys','Paged.hbs');
      expect(t.sent.map(decodePresetSyncFrame).find(f=>f.payload[1]===65)?.payload[2]).toBe(2);
    }finally{c.close();}
  });
  it('copies named sampler instruments with verified offsets and safe human filenames',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t);try{await c.uploadSamplerNamed(new Uint8Array(512),'My instruments','Warm piano.hbs');const frames=t.sent.map(decodePresetSyncFrame);const begin=frames.find(f=>f.payload[1]===65)!.payload;expect(begin.slice(5,5+14)).toEqual(Array.from('My instruments',x=>x.charCodeAt(0)));const chunks=frames.filter(f=>f.payload[1]===66);let offset=0;for(const f of chunks){const p=f.payload;expect(p[2]).toBe(16);expect(p.slice(3,8).reduce((a,b)=>a*128+b,0)).toBe(offset);const n=p[8]*128+p[9];expect(n).toBeGreaterThan(0);expect(n).toBeLessThanOrEqual(256);expect(p).toHaveLength(10+n+Math.ceil(n/7));expect(p.slice(10).every(v=>v===0)).toBe(true);offset+=n;}expect(offset).toBe(512);expect(frames.at(-1)!.payload[1]).toBe(67);await expect(c.uploadSamplerNamed(new Uint8Array(512),'../bad','Test.hbs')).rejects.toThrow(/plain/);t.badSamplerOffset=true;await expect(c.uploadSamplerNamed(new Uint8Array(512),'My instruments','Other.hbs')).rejects.toThrow(/offset/);}finally{c.close();}});
  it("stops before selecting the SD piano and decodes sampler acknowledgements",async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t);try{
      await c.samplerSource('piano');await c.samplerParameter(4,18000);await c.samplerSource('patch');
      const frames=t.sent.map(decodePresetSyncFrame);expect(frames.findIndex(f=>f.payload[1]===2)).toBeLessThan(frames.findIndex(f=>f.payload[1]===51));
      expect(frames.filter(f=>f.payload[1]===51).map(f=>f.payload.slice(2))).toEqual([encodeU14(1),encodeU14(0)]);expect(frames.some(f=>f.payload[1]===46)).toBe(true);
    }finally{c.close();}
  });
  it("uses one source-ID encoding for working, piano and stored instruments",async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t);
    try{for(const id of [0,1,2,127,128,1025,8192,8194,9217])await c.samplerInstrument(id);
      expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===51).map(f=>f.payload.slice(2))).toEqual([0,1,2,127,128,1025,8192,8194,9217].map(encodeU14));
      for(const id of [1026,8193,9218,16384]){await expect(c.samplerInstrument(id)).rejects.toThrow();await expect(c.start(6,id)).rejects.toThrow();}
    }finally{c.close();}
  });
  it("rejects obsolete sample metadata instead of inventing loop settings",async()=>{
    for(const length of [17,18,28]){
      const t=new Transport();t.sampleReplyLength=length;const c=new PhysicalSynthClient(t);
      try{await expect(c.read()).rejects.toThrow(/sample response/);}finally{c.close();}
    }
  });
  it("configures samples without changing stored Drive and Pin",async()=>{
    const t=new Transport(),c=new PhysicalSynthClient(t);t.state=0;
    try{await c.setSample({enabled:false,gain:32768,direct:65535,name:"",frames:[]});const state=await c.read();expect(state.preset.parameters[26]).toBe(initialPreset.parameters[26]);expect(state.preset.parameters[29]).toBe(initialPreset.parameters[29]);expect(t.sent.map(decodePresetSyncFrame).find(f=>f.payload[1]===24)?.payload).toHaveLength(9);}finally{c.close();}
  });

  it("waits for codec startup on the first sample preview, then previews immediately",async()=>{
    vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]});const t=new Transport(),c=new PhysicalSynthClient(t);
    try{
      await c.setSample({enabled:true,gain:32768,direct:65535,name:'Test',frames:[0,12000,-12000,0]});
      const first=c.previewSample();await vi.advanceTimersByTimeAsync(0);await vi.advanceTimersByTimeAsync(1999);
      expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===25)).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(1);await first;
      expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===25)).toHaveLength(1);
      await c.previewSample();
      expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===25)).toHaveLength(2);
      await c.start();const restarted=c.previewSample();await vi.advanceTimersByTimeAsync(0);await vi.advanceTimersByTimeAsync(1999);
      expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===25)).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);await restarted;
      expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===25)).toHaveLength(3);
    }finally{c.close();vi.useRealTimers();}
  });

  it("decodes signed flat/tilted motion and rejects invalid routes",()=>{
    const packet=[17,1,1,...encodeU21(49151),...encodeU21(16384),...Array(66).fill(65536).flatMap(encodeU21),...encodeU21(65534)];
    expect(decodeMotion(packet).tiltX).toBeCloseTo(.5,3);expect(decodeMotion(packet).tiltY).toBeCloseTo(-.5,3);
    expect(decodeMotion(packet).rock).toBeCloseTo(1,3);
    // Tilt may move Volume (7), and never a choice such as Contact (8).
    const moved=(id:number)=>[...packet.slice(0,9+id*6),...encodeU21(65536+9000),...packet.slice(12+id*6)];
    expect(decodeMotion(moved(7)).tiltRoutes[14]).toBe(9000);expect(()=>decodeMotion(moved(8))).toThrow("Invalid motion state.");
    expect(()=>decodeMotion(packet.slice(0,207))).toThrow();expect(()=>decodeMotion([...packet.slice(0,207),...encodeU21(65535)])).toThrow();
    expect(()=>decodeMotion([17,1,1,...encodeU21(65535),...packet.slice(6)])).toThrow();
    const routes=Array(66).fill(0);routes[14]=1;expect(physicalPresetFromUnknown({...initialPreset,tiltRoutes:routes}).tiltRoutes).toEqual(routes); // Volume takes tilt.
    routes[14]=0;routes[16]=1;expect(()=>physicalPresetFromUnknown({...initialPreset,tiltRoutes:routes})).toThrow();
  });

  it("round-trips ordered singleton effects and rejects duplicate instances",async()=>{
    const fx={...defaultFx(),order:[4,1,2]};
    expect(physicalPresetFromUnknown({...initialPreset,effects:fx}).effects).toEqual(fx);
    expect(()=>validateFx({...fx,order:[1,1]})).toThrow();
    expect(validateFx({...fx,order:[7,8,9]}).order).toEqual([7,8,9]);expect(()=>validateFx({...fx,order:[10]})).toThrow();
    expect(()=>validateFx({...fx,values:fx.values.map((row,i)=>i===8?[row[0],row[1],4,0]:row)})).toThrow(); // Four tilt polarities.
    expect(()=>validateFx({...fx,values:fx.values.map((row,i)=>i===6?[0,0,2,0]:row)})).toThrow(); // Duo or Quad only.
    expect(()=>validateFx({...fx,values:[[65536,0,0,0]]})).toThrow();
    const transport=new Transport(),client=new PhysicalSynthClient(transport);
    const result=await client.effects(fx);expect(result.preset.effects).toEqual(fx);
    expect(decodePresetSyncFrame(transport.sent[0]).payload.slice(2,7)).toEqual([4,1,2,0,0]);
    expect(client.supportsDelay).toBe(true);
    client.close();
    // A board on firmware up to 1.0.7 refuses today's write. Sync asks what it has, then writes the rack
    // its way: fourteen rows, twenty targets, tag 22. The Delay waits for the update; the rest keeps working.
    {const old=new Transport();old.legacyFx=true;const c=new PhysicalSynthClient(old);
     const written=await c.effects(fx);expect(written.preset.effects).toEqual(fx);expect(c.supportsDelay).toBe(false);
     const writes=old.sent.map(bytes=>decodePresetSyncFrame(bytes).payload).filter(p=>p[1]===11);
     expect(writes.map(p=>[p.length,p[p.length-1]])).toEqual([[698,roomFxSchema],[647,22]]);
     const read=await c.readEffects();expect(read.values).toHaveLength(16);expect(read.routes).toHaveLength(fxRouteCount);expect(read.values[14]).toEqual(defaultFx().values[14]);
     await expect(c.effects({...fx,order:[2,9]})).rejects.toThrow("Update Advanced firmware for the Delay.");
     // Firmware 1.0.8 has the Delay but not its sides: the same layout under tag 23.
     {const board=new Transport();board.delayOnlyFx=true;const d=new PhysicalSynthClient(board);
      const delayed={...fx,order:[2,9]};
      const result=await d.effects(delayed);expect(result.preset.effects).toEqual(delayed);expect(d.supportsDelay).toBe(true);expect(d.supportsDelaySides).toBe(false);
      expect(board.sent.map(bytes=>decodePresetSyncFrame(bytes).payload).filter(p=>p[1]===11).map(p=>[p.length,p[p.length-1]])).toEqual([[698,roomFxSchema],[698,23]]);
      const sided=(row:number[])=>({...delayed,values:delayed.values.map((r,i)=>i===15?row:r)});
      for(const row of [[0,2,0,0],[0,0,9000,0],[0,0,0,3]])await expect(d.effects(sided(row))).rejects.toThrow("Update Advanced firmware for the Delay's Ping-pong amount, Offset and Skew.");
      // Full Ping-pong from the left is what that board has; a rack without the Delay is written with it off.
      await d.effects(sided([0,1,0,0]));
      board.sent=[];await d.effects({...sided([0,2,9000,3]),order:[2]});
      const wire=decodePresetSyncFrame(board.sent[0]).payload;expect(wire[wire.length-1]).toBe(23);expect(unpackWords16(wire.slice(10,10+183),80).slice(60,64)).toEqual([0,0,9000,3]);
      d.close();}
     // Firmware 1.0.9 and 1.0.10 have the sides, with Ping-pong off or full from either.
     {const board=new Transport();board.sidesFx=true;const d=new PhysicalSynthClient(board);
      const sided=(row:number[])=>({...fx,order:[2,9],values:fx.values.map((r,i)=>i===15?row:r)});
      const result=await d.effects(sided([0,2,9000,3]));expect(result.preset.effects).toEqual(sided([0,2,9000,3]));
      expect(d.supportsDelaySides).toBe(true);expect(d.supportsPingPongAmount).toBe(false);
      expect(board.sent.map(bytes=>decodePresetSyncFrame(bytes).payload).filter(p=>p[1]===11).map(p=>p[p.length-1])).toEqual([roomFxSchema,24]);
      await expect(d.effects(sided([0,49152,0,0]))).rejects.toThrow("Update Advanced firmware to set the Delay's Ping-pong part of the way.");
      // Without the Delay in the rack nothing is heard of it: the nearest setting that board has goes in its place.
      board.sent=[];await d.effects({...sided([0,20000,9000,3]),order:[2]});
      const wire=decodePresetSyncFrame(board.sent[0]).payload;expect(wire[wire.length-1]).toBe(24);expect(unpackWords16(wire.slice(10,10+183),80).slice(60,64)).toEqual([0,2,9000,3]);
      d.close();}
     // Known to be an older board, it is written its own way at once.
     old.sent=[];await c.effects({...fx,order:[5]});expect(old.sent.map(bytes=>decodePresetSyncFrame(bytes).payload).filter(p=>p[1]===11).map(p=>p.length)).toEqual([647]);
     c.close();}
  });
  it("validates presets and rejects unsupported or malformed state before use", () => {
    expect(decodePhysicalState(payload()).preset.parameters).toEqual(initialPreset.parameters);
    expect(() => decodePhysicalState(payload().slice(1))).toThrow();
    expect(() => physicalPresetFromUnknown({ ...initialPreset, routes: [0] })).toThrow();
    expect(() => physicalPresetFromUnknown({ ...initialPreset, parameters: [NaN, 0, 0, 0] })).toThrow();
    expect(() => physicalPresetFromUnknown({ ...initialPreset, routes: Array(12).fill(65537) })).toThrow();
    expect(() => physicalPresetFromUnknown({ ...initialPreset, format: "hexboard-v3" })).toThrow();
    for (let version = 1; version < 22; version++)
      expect(() => physicalPresetFromUnknown({ ...initialPreset, format: `hexboard.physical.v${version}` })).toThrow(/supported physical string preset/);
    expect(physicalPresetFromUnknown(JSON.parse(JSON.stringify(initialPreset)))).toEqual(initialPreset);
  });
  it("encodes fractional retunes and full negative bend independently, then sends complete presets", async () => {
    const t = new Transport(), c = new PhysicalSynthClient(t);
    await Promise.all([c.retuneHz(61, 0, 261.123456), c.bend(-2), c.apply(initialPreset)]);
    const frames = t.sent.map(decodePresetSyncFrame);
    expect(frames.slice(0,2).map(f=>f.payload[1])).toEqual([6,5]);
    const operations=frames.map(f=>f.payload[1]);expect(operations.indexOf(24)).toBeLessThan(operations.indexOf(7));expect(operations.indexOf(21)).toBeLessThan(operations.indexOf(23));expect(operations.indexOf(23)).toBeLessThan(operations.lastIndexOf(24));
    expect(frames[0].payload.slice(5)).toHaveLength(5);
    expect(frames[1].payload).toEqual([17, 5, 0, 0, 0]);
    expect(frames.find(f=>f.payload[1]===7)!.payload).toHaveLength(399);
    expect(t.listeners.size).toBe(0); c.close();
  });
  it("maps pressure to pickup without changing output gain", () => {
    const light = effectiveParameters(initialPreset, [0.8, 0, 0]), deep = effectiveParameters(initialPreset, [0.8, 1, 0]);
    expect(deep[5]).toBeGreaterThan(light[5]); expect(deep[7]).toBe(light[7]);
    expect(() => physicalPresetFromUnknown({ ...initialPreset, routes: initialPreset.routes.map((v, i) => i === 24 ? 1 : v) })).toThrow();
  });
  it("round-trips factory sounds and evaluates pressure-to-clearance contacts", () => {
    for (const preset of factoryPhysicalPresets) expect(physicalPresetFromUnknown(preset)).toEqual(preset);
    const marbles = factoryPhysicalPresets.find(p => p.name === "Falling Marbles")!;
    expect(marbles.parameters[16]).toBeGreaterThan(32768); expect(marbles.parameters[17]).toBeGreaterThan(0);
    const bounce = factoryPhysicalPresets.find(p => p.name === "Pressure Bounce")!;
    expect(effectiveParameters(bounce,[1,1,0])[9]).toBeLessThan(effectiveParameters(bounce,[1,0,0])[9]);
    expect(() => physicalPresetFromUnknown({ ...bounce, routes: bounce.routes.map((v,i) => i === 25 ? 1 : v) })).toThrow();
  });
  it("supports long releases and independent bow controls",()=>{
    expect(releaseSeconds(65535)).toBeCloseTo(60,0);
    const bow=factoryPhysicalPresets.find(p=>p.name==="Pressure Bow")!;
    expect(bow.parameters[21]).toBe(65535);expect(effectiveParameters(bow,[.8,1,0])[22]).toBeGreaterThan(effectiveParameters(bow,[.8,0,0])[22]);
    expect(()=>physicalPresetFromUnknown({...bow,routes:bow.routes.map((v,i)=>i===64?1:v)})).toThrow();
  });
  it("round-trips the offered velocity engines and opens retired ones as Threshold Strike", async () => {
    expect(factoryPhysicalPresets.find(p=>p.name==="Pressure Bow")!.velocityEngine).toBe(4);
    for (const saved of [0,1,2,3,4]) {
      const velocityEngine = saved === 4 ? 4 : 0;
      expect(physicalPresetFromUnknown(JSON.parse(JSON.stringify({...initialPreset,velocityEngine:saved})))).toEqual({...initialPreset,velocityEngine});
      expect(decodePhysicalState([...payload().slice(0,-1),saved]).preset.velocityEngine).toBe(velocityEngine);
    }
    for (const velocityEngine of [-1,5,1.5,undefined,"4"]) {
      expect(()=>physicalPresetFromUnknown({...initialPreset,velocityEngine})).toThrow();
    }
    expect(()=>decodePhysicalState([...payload().slice(0,-1),5])).toThrow();
    const transport=new Transport(),client=new PhysicalSynthClient(transport);
    await client.velocityEngine(4); await client.apply({...initialPreset,velocityEngine:4});
    const frames=transport.sent.map(decodePresetSyncFrame);
    expect(frames[0].payload).toEqual([17,9,4]);
    expect(frames.find(f=>f.payload[1]===7)!.payload.at(-1)).toBe(4);
    expect(frames.find(f=>f.payload[1]===7)!.payload).toHaveLength(399);
    client.close();
  });
  it("encodes arbitrary frequencies with less than a millihertz of pairwise beat error", () => {
    const decode = (hz: number) => 2 ** ((encodeLogPitchHz(hz).reduce((v, b) => v * 128 + b, 0) - 2 ** 31) / 2 ** 24);
    for (const hz of [12.25, 261.123456, 1000, 4000]) {
      expect(Math.abs((decode(hz + 0.1) - decode(hz)) - 0.1)).toBeLessThan(0.001);
    }
    expect(() => encodeLogPitchHz(NaN)).toThrow(); expect(() => encodeLogPitchHz(0)).toThrow();
    // The output meter rides on the expression reply: peak, then limiter gain.
    // Each value is the top half of a float: 0x3f80 is 1.0, 0x3f00 is 0.5.
    const live = decodePhysicalExpression([17, 0, 61, 1, 100, ...encodeU21(32768), 0, ...encodeU21(0x3f80), ...encodeU21(0x3f00)]);
    expect(live.pressure).toBe(32768); expect(live.peak).toBe(1); expect(live.limiter).toBe(.5);
    expect(meterValue(0)).toBe(0); expect(meterValue(0x3e80)).toBe(.25); expect(meterValue(0x3f40)).toBe(.75); expect(meterValue(0x7fc0)).toBe(0);
    const idle = decodePhysicalExpression([17, 0, 61, 1, 100, ...encodeU21(32768), 0, ...encodeU21(0), ...encodeU21(0x3f80)]);
    expect(idle.peak).toBe(0); expect(idle.limiter).toBe(1);
    expect(() => decodePhysicalExpression([17, 0, 61, 1, 100, ...encodeU21(65536), 0, ...encodeU21(0), ...encodeU21(65535)])).toThrow();
    expect(() => decodePhysicalExpression([17, 0, 61, 1, 100, ...encodeU21(32768), 0])).toThrow('output meter');
  });
  it("loads, edits and reconnects non-default envelope/LFO controls and signed routes",async()=>{
    const transport=new Transport(),client=new PhysicalSynthClient(transport);const modulation=defaultModulation();modulation.settings[0]=55000;modulation.settings[9]=52428;modulation.routes[14]=65536;modulation.routes[11]=-24000;
    expect((await client.apply({...initialPreset,modulation})).preset.modulation).toEqual(modulation);
    expect((await client.read()).preset.modulation).toEqual(modulation);
    await client.modSetting(147,40000);expect((await client.read()).preset.modulation.settings[147]).toBe(40000);await client.modSetting(147,32768);await client.modSetting(8,44000);await client.modRoute(5,1,-32000);const changed=await client.read();expect(changed.preset.modulation.settings[8]).toBe(44000);expect(changed.preset.modulation.routes[11]).toBe(-32000);client.close();
  });
  it("cancels pending operations and detaches listeners on disconnect", async () => {
    const t = new Transport(); t.respond = false;
    const c = new PhysicalSynthClient(t), pending = c.read();
    await Promise.resolve(); await Promise.resolve();
    c.close(); await expect(pending).rejects.toBeInstanceOf(SynthRequestCancelledError);
    expect(t.listeners.size).toBe(0);
    await expect(c.read()).rejects.toBeInstanceOf(SynthRequestCancelledError);
  });
  it("does not report a board disconnect when an old editor cancels requests", async () => {
    const transport = new Transport(); transport.respond = false;
    const retired = new PhysicalSynthClient(transport);
    const active = retired.status().catch(error => error);
    const queued = retired.expression().catch(error => error);
    await Promise.resolve(); await Promise.resolve();
    retired.close();
    transport.respond = true;
    const replacement = new PhysicalSynthClient(transport);
    try {
      expect((await replacement.status()).state).toBe("playing");
      for (const error of await Promise.all([active, queued])) {
        expect(error).toBeInstanceOf(SynthRequestCancelledError);
        expect(synthErrorMessage(error)).toBeUndefined();
      }
      expect((await replacement.status()).state).toBe("playing");
      expect(transport.listeners.size).toBe(0);
    } finally { replacement.close(); }
  });
  it("still displays real reply failures and can use the same connection afterward", async () => {
    vi.useFakeTimers();
    const transport = new Transport(); transport.respond = false;
    const client = new PhysicalSynthClient(transport);
    try {
      const pending = client.status().catch(error => error);
      await vi.advanceTimersByTimeAsync(5000);
      const error = await pending;
      expect(error).not.toBeInstanceOf(SynthRequestCancelledError);
      expect(synthErrorMessage(error)).toMatch(/board did not reply/i);
      transport.respond = true;
      expect((await client.status()).state).toBe("playing");
      expect(transport.listeners.size).toBe(0);
    } finally { client.close(); vi.useRealTimers(); }
  });
  it("restores a browser draft instead of replacing it with factory defaults", () => {
    vi.stubGlobal("window", { localStorage: { getItem: (key: string) => key.endsWith("draft.v1")
      ? JSON.stringify({ ...initialPreset, name: "Retained draft", parameters: initialPreset.parameters.map((v, i) => i ? v : 5566) }) : "[]" } });
    try {
      const html = renderToStaticMarkup(createElement(PhysicalSynthEditor));
      expect(html).toContain('value="Retained draft"');
      expect(html).toContain('aria-valuenow="5566"');
    } finally { vi.unstubAllGlobals(); }
  });
  it("shows bow character and independent impact editing for a retained bow/marble patch",()=>{
    const bow=factoryPhysicalPresets.find(p=>p.name==="Pressure Bow")!;
    const patch={...bow,parameters:bow.parameters.map((v,i)=>i===8?65535:v)};
    vi.stubGlobal("window",{localStorage:{getItem:(key:string)=>key.endsWith("draft.v1")?JSON.stringify(patch):"[]"}});
    try {
      const html=renderToStaticMarkup(createElement(PhysicalSynthEditor));
      expect(html).toContain('aria-label="Bow character"');
      expect(html).toContain('aria-label="Marble material preset"');
      expect(html).toContain('aria-label="Drop center"');
      expect(html).toContain('<option value="clean" selected="">Clean bow</option>');
      expect(html).toContain('aria-label="Bow speed"');expect(html).toContain('aria-label="Bow force"');
    } finally {vi.unstubAllGlobals();}
  });
  it("offers the exciter as a dropdown with Natural and Clean bows",()=>{
    const bow=factoryPhysicalPresets.find(p=>p.name==="Pressure Bow")!;
    const patch={...bow,parameters:bow.parameters.map((v,i)=>i===21?exciterValues.natural:v)};
    vi.stubGlobal("window",{localStorage:{getItem:(key:string)=>key.endsWith("draft.v1")?JSON.stringify(patch):"[]"}});
    try {
      const html=renderToStaticMarkup(createElement(PhysicalSynthEditor));
      expect(html).toContain('aria-label="Exciter"');
      expect(html).toContain('<option value="natural" selected="">Natural bow</option>');
      expect(html).toContain('<option value="sample">Sample</option>');
      expect(html).not.toContain('aria-label="Striker material preset"');
      expect(html).not.toContain('aria-label="String material preset"');
      for(const name of ["Nylon","Wood","Glass","Ceramic"])expect(html).toContain('aria-label="String material · '+name+'"');
      expect(html).not.toContain('aria-label="Edit dispersion"');
      expect(html).toContain('data-mod-target="43"');
      expect(html).toContain('>Contour</strong>');
      expect(html).toContain('aria-label="Bow character"');
    } finally {vi.unstubAllGlobals();}
    expect([0,32767,32768,49151,49152,65535].map(bowKind)).toEqual(["strike","strike","natural","natural","clean","clean"]);
    expect(physicalParameters[21].describe(exciterValues.natural)).toBe("Natural bow");
  });
  it("recalls each SkyBow attack with its material controls and preserves old strike words",()=>{
    for(const mode of ["strike","felt","double","scrape","pluck","plectrum","brush","reed","jet","ebow","tremolo"] as const){
      const value=exciterValues[mode];
      const patch=physicalPresetFromUnknown({...initialPreset,parameters:initialPreset.parameters.map((v,i)=>i===21?value:i===8?65535:v)});
      expect(exciterKind(patch.parameters[21])).toBe(mode);
      expect(physicalParameters[21].describe(value)).toBe(exciterNames[mode]);
      vi.stubGlobal("window",{localStorage:{getItem:(key:string)=>key.endsWith("draft.v1")?JSON.stringify(patch):"[]"}});
      try{
        const html=renderToStaticMarkup(createElement(PhysicalSynthEditor));
        expect(html).toContain(`<option value="${mode}" selected="">${exciterNames[mode]}</option>`);
        expect(html).toContain(`aria-label="${exciterNames[mode]} position"`);
        expect(html).toContain(`data-exciter="${mode}"`);
        if(mode==="reed"||mode==="jet"||mode==="ebow"||mode==="tremolo"){
          const axis={reed:"Embouchure",jet:"Overblow",ebow:"Upper partials",tremolo:"strokes/s"};
          expect(html).toContain(axis[mode]);
          expect(html.includes('class="feedback-zone"')).toBe(mode!=="tremolo");
          expect(html.includes("Feedback starts at 40%")).toBe(mode!=="tremolo");
          expect(html).not.toContain('aria-label="Striker material preset"');
        }else if(mode==="plectrum"||mode==="brush"){
          expect(html).toContain(mode==="plectrum"?"Pick stiffness":"Bristle stiffness");
          expect(html).toContain(mode==="plectrum"?"Travel speed":"bristles/s");
          expect(html).not.toContain('aria-label="Striker material preset"');
        }else for(const material of ["Wood","Steel","Plastic","Rubber","Glass"])
          expect(html).toContain('aria-label="Striker material · '+material+'"');
        expect(html).toContain('aria-label="Marble material preset"');
      }finally{vi.unstubAllGlobals();}
    }
    expect([1,0x5300,0x5305,32767].map(exciterKind)).toEqual(["strike","strike","strike","strike"]);
  });
  it("keeps activation visible offline and explains how to connect", () => {
    const html = renderToStaticMarkup(createElement(PhysicalSynthEditor));
    expect(html).toContain(">Library<");
    expect(html).toContain("Start synth"); expect(html).toContain("Connect Advanced to play");
  });
});

 it("round trips Body controls, pin position and irregularity without enabling delay",()=>{
 const p=physicalPresetFromUnknown({...initialPreset,effects:{...defaultFx(),values:defaultFx().values.map((row,i)=>i===4?[40000,12000,63000,24000]:row)},parameters:initialPreset.parameters.map((v,i)=>i===28?48000:i===29?50000:i===30?8000:v)});
 expect(physicalPresetFromUnknown(JSON.parse(JSON.stringify(p)))).toEqual(p);expect(p.effects.order).toEqual([]);
 const m=defaultModulation();m.routes[56]=1000;m.routes[60]=2000;expect(validateModulation(m)).toEqual(m);
 });

it("round-trips direct sample mix with live pressure/LFO routes",()=>{
 const preset=structuredClone(initialPreset);preset.parameters[32]=17000;preset.sample.direct=17000;
 preset.routes[97]=22000;preset.modulation.routes[65]=16000;
 preset.sample.enabled=true;preset.sample.frames=[0,1000,-1000,0];
 const loaded=physicalPresetFromUnknown(JSON.parse(JSON.stringify(preset)));
 expect(loaded).toEqual(preset);
 expect(effectiveParameters(loaded,[0,1,0,0,0,0,1])[32]).toBeCloseTo(17000/65535+38000/65536);
});

it('applies loop geometry while stopped and resumes after configuration',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);
 try{await c.setSample({enabled:true,gain:32768,direct:65535,name:'Loop',frames:Array(1600).fill(10000),loop:{mode:1,start:100,end:1400,crossfade:160}});const commands=t.sent.map(decodePresetSyncFrame).map(f=>f.payload);const loop=commands.findIndex(p=>p[1]===27);expect(commands[loop]).toEqual([17,27,1,...encodeU21(100),...encodeU21(1400),...encodeU21(160)]);expect(commands.slice(0,loop).some(p=>p[1]===2)).toBe(true);expect(commands.slice(loop+1).some(p=>p[1]===1)).toBe(true);expect(t.state).toBe(1);}finally{c.close();}
});

it('names both strings\' pitch knobs alike and shows whether Partner follows String',()=>{
 for(const interval of [4,ratioWord(3,2),1]){
  const patch=structuredClone(initialPreset);
  patch.modulation.settings[pitchWords.partner]=interval;
  patch.modulation.settings[pitchWords.partnerTune]=2387;
  vi.stubGlobal('window',{localStorage:{getItem:(key:string)=>key.endsWith('draft.v1')?JSON.stringify(patch):'[]'}});
  try{
   const html=renderToStaticMarkup(createElement(PhysicalSynthEditor));
   expect(html.match(/<strong>Offset<\/strong>/g)).toHaveLength(2);expect(html.match(/<strong>Fine<\/strong>/g)).toHaveLength(2);
   for(const name of ['String Offset','String Fine','Partner Offset','Partner Fine'])expect(html).toContain('aria-label="'+name+'"');
   expect(html).toMatch(/aria-pressed="true"[^>]*>Follow String</);
   expect(html).toContain('-0.13 st');
   expect(html).not.toContain('Custom detune');
   expect(html).toContain('aria-label="Numerator"');
   for(const name of ['Pair ring','Feed point','AM','Hold'])expect(html).toContain('<strong>'+name+'</strong>');
  }finally{vi.unstubAllGlobals();}
 }
});

it('keeps Drive and Touch explicit choices with the full sample rack',()=>{
 for(const fullRack of [false,true]){
  const patch=structuredClone(initialPreset);
  patch.sample={...patch.sample,enabled:true,frames:[0,12000,-12000,0]};
  patch.effects={...defaultFx(),order:fullRack?[1,2,3]:[1,2]};
  patch.parameters[26]=patch.parameters[29]=20000;patch.effects.values[4][0]=20000;
  patch.modulation.settings[pitchWords.partner]=2;
  vi.stubGlobal('window',{localStorage:{getItem:(key:string)=>key.endsWith('draft.v1')?JSON.stringify(patch):'[]'}});
  try{const html=renderToStaticMarkup(createElement(PhysicalSynthEditor));
   expect(html).toContain('Edit sample…');
   for(const name of ['Left pickup','Touch','Surface','Offset','Balance','Pair tone'])expect(html).toContain('<strong>'+name+'</strong>');
   for(const name of ['Drive','Touch','Morph','Decay']){const group=html.match(new RegExp('<div class="physical-control"([^>]*)><strong>'+name+'</strong>'));expect(group).not.toBeNull();expect(group![1]).not.toContain('data-unavailable="true"');}
   const characters=html.match(/<div class="source-tabs drive-characters"([^>]*)>([\s\S]*?)<\/div>/)!;expect(characters[1].includes('data-unavailable="true"')).toBe(false);
  }finally{vi.unstubAllGlobals();}
 }
});

it('gives every part of the string a titled box, and says what one that is off could add',()=>{
 const render=(patch:typeof initialPreset)=>{
  vi.stubGlobal('window',{localStorage:{getItem:(key:string)=>key.endsWith('draft.v1')?JSON.stringify(patch):'[]'}});
  try{return renderToStaticMarkup(createElement(PhysicalSynthEditor));}finally{vi.unstubAllGlobals();}
 };
 const box=(html:string,id:string)=>html.match(new RegExp('<fieldset class="sky-block" id="sky-'+id+'"([^>]*)><legend>([\\s\\S]*?)</legend>([\\s\\S]*?)</fieldset>'))!;
 const patch=structuredClone(initialPreset);
 patch.parameters[8]=patch.parameters[26]=patch.parameters[29]=0;patch.effects.values[4][0]=0;
 patch.parameters[27]=65535;
 const off=render(patch);
 for(const id of ['partner','touch','contact','drive','body']){
  const [,open,,inside]=box(off,id);
  expect(open).toContain('data-off="true"');expect(inside).toMatch(/class="sky-offer">(Adds|Rests) /);
 }
 // Its stored character is out of sight, and each note's Volume is always within reach.
 expect(box(off,'drive')[3]).not.toContain('drive-characters');expect(box(off,'pickups')[3]).toContain('<strong>Volume</strong>');
 for(const id of ['exciter','string','pickups'])expect(box(off,id)[1]).not.toContain('data-off');
 expect(box(off,'string')[3]).toContain('<strong>Contour</strong>');
 patch.parameters[8]=32768;patch.parameters[26]=patch.parameters[29]=20000;patch.effects.values[4][0]=20000;patch.modulation.settings[pitchWords.partner]=2;
 const on=render(patch);
 for(const id of ['partner','touch','contact','drive','body']){expect(box(on,id)[1]).not.toContain('data-off');expect(box(on,id)[3]).not.toContain('sky-offer');}
 expect(box(on,'drive')[3]).toContain('drive-characters');expect(box(on,'body')[3]).toContain('aria-label="Edit body"');
});

it('says to update a board that cannot pan the strings or move Volume with every source',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);Object.assign(c,{settingCount:503});
 expect(c.supportsPartnerPan||c.supportsVolumeRoutes).toBe(false);
 for(const source of [0,1,2,3,4,9])await expect(c.apply(routePatch(initialPreset,7,source,30000))).rejects.toThrow('to move Volume');
 const panned=structuredClone(initialPreset);panned.modulation.settings[503]=150;await expect(c.apply(panned)).rejects.toThrow('to pan String');
});
it('says to update a board whose Partner cannot be wide by itself, and leaves the rest working',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);Object.assign(c,{settingCount:519});
 expect(c.supportsPanRoutes).toBe(true);expect(c.supportsPartnerWidth).toBe(false);
 const wide=structuredClone(initialPreset);wide.modulation.settings[519]=30000;await expect(c.apply(wide)).rejects.toThrow('for Partner Width');
 await expect(c.apply(routePatch(initialPreset,pairWidth,1,30000))).rejects.toThrow('for Partner Width');
});
it('keeps Pan on a board that cannot modulate it, and says to update for its connections',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);Object.assign(c,{settingCount:504});
 expect(c.supportsPartnerPan&&c.supportsVolumeRoutes).toBe(true);expect(c.supportsPanRoutes).toBe(false);
 await expect(c.apply(routePatch(initialPreset,pairPan,1,30000))).rejects.toThrow('to modulate Pan');
});

it('reports acknowledged sample frames and clears progress after completion',async()=>{
 const t=new Transport(),events:(Progress|undefined)[]=[],c=new PhysicalSynthClient(t,p=>events.push(p));
 try{await c.setSample({enabled:true,gain:32768,direct:65535,name:'Progress',frames:Array(1024).fill(1000)});const sent=events.filter((p):p is Progress=>p?.label==='Sending sample…');expect(sent[0]).toMatchObject({completed:0,total:1024});expect(sent.at(-1)).toMatchObject({completed:1024,total:1024});expect(sent.map(p=>p.completed)).toEqual([...sent.map(p=>p.completed)].sort((a,b)=>a!-b!));expect(events.some(p=>p?.label==='Preparing synth…'&&p.completed===undefined)).toBe(true);expect(events.at(-1)).toBeUndefined();}finally{c.close();}
});
it('clears sample progress when the connection is closed mid-operation',async()=>{
 vi.useFakeTimers();const t=new Transport();t.respond=false;const events:(Progress|undefined)[]=[],c=new PhysicalSynthClient(t,p=>events.push(p));
 try{const pending=c.setSample({enabled:true,gain:32768,direct:65535,name:'Cancel',frames:[0,1000,-1000,0]});const rejected=expect(pending).rejects.toBeInstanceOf(SynthRequestCancelledError);await vi.advanceTimersByTimeAsync(0);c.close();await rejected;expect(events.at(-1)).toBeUndefined();expect(t.listeners.size).toBe(0);}finally{c.close();vi.useRealTimers();}
});
it('renders measured transfer progress and honest indeterminate preparation',()=>{
 const measured=renderToStaticMarkup(createElement(SynthProgress,{progress:{label:'Sending sample…',completed:512,total:1024}}));expect(measured).toContain('50%');expect(measured).toContain('value="512"');expect(measured).toContain('max="1024"');
 const waiting=renderToStaticMarkup(createElement(SynthProgress,{progress:{label:'Starting synth…'}}));expect(waiting).toContain('<progress');expect(waiting).not.toContain('value=');expect(waiting).not.toContain('%');
});

it('stores explicit loads while stopped, after the complete patch, then resumes',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t),events:(Progress|undefined)[]=[];
 const observed=new PhysicalSynthClient(t,p=>events.push(p));
 try{await observed.load(initialPreset);const ops=t.sent.map(decodePresetSyncFrame).map(f=>f.payload[1]);const save=ops.indexOf(28);expect(save).toBeGreaterThan(ops.indexOf(24));expect(ops.slice(0,save)).toContain(2);expect(ops.slice(save+1)).toContain(1);expect(ops.indexOf(61)).toBeLessThan(ops.indexOf(2));expect(ops.indexOf(62)).toBeGreaterThan(ops.indexOf(1));expect(t.state).toBe(1);expect(events.some(p=>p?.label==='Saving startup patch…')).toBe(true);}finally{c.close();observed.close();}
});
it('does not save ordinary RAM apply or live parameter changes',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);try{await c.apply(initialPreset);await c.parameter(0,30000);expect(t.sent.map(decodePresetSyncFrame).some(f=>f.payload[1]===28)).toBe(false);}finally{c.close();}
});

it('clears an old full graph before a valid replacement even in a fresh client',async()=>{
 const t=new Transport();for(const id of [0,1,3,6,5,14,15,26,22,23])t.modulation.routes[id*2]=1000;
 const p=physicalPresetFromUnknown(initialPreset);for(const id of [2,10,11,12,13,24,25])p.routes[id*3+1]=1000;
 const c=new PhysicalSynthClient(t);try{await c.apply(p);const ops=t.sent.map(decodePresetSyncFrame).map(f=>f.payload[1]);expect(ops.indexOf(17)).toBeLessThan(ops.indexOf(7));expect(ops.filter(op=>op===7)).toHaveLength(2);}finally{c.close();}
});

it('reads device-owned pedal / joystick values without writing hardware settings',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t);try{const state=await c.controls();expect(state.expression).toBeCloseTo(.5,4);expect(state.modulation).toBe(-1);expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===52).every(f=>f.payload.length===2)).toBe(true);await c.controllerRoute(22,1,40000);expect(t.sent.map(decodePresetSyncFrame).some(f=>f.payload[1]===54&&f.payload[2]===22&&f.payload[3]===1)).toBe(true);}finally{c.close();}});

it('explicitly clears a previous device sample even with a fresh browser client',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t);t.state=0;try{await c.apply(initialPreset);const sent=t.sent.map(decodePresetSyncFrame);expect(sent.some(f=>f.payload[1]===21&&f.payload.slice(2,5).every(v=>v===0))).toBe(true);expect(sent.some(f=>f.payload[1]===23)).toBe(true);}finally{c.close();}});

it('polls an automatic-storage catalog operation through completion',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t),progress:number[]=[];try{const result=await c.presetCatalog(0,0,0,s=>progress.push(s.progress));expect(result).toMatchObject({phase:2,medium:2,mask:1,elapsedMs:100});expect(progress).toEqual([0,100]);expect(t.listeners.size).toBe(0);}finally{c.close();}});

it('uses wide device IDs and preserves the top occupancy bit in folder pages',async()=>{const t=new Transport(),c=new PhysicalSynthClient(t);try{await c.presetCatalog(0,2080,1);expect(decodePresetSyncFrame(t.sent[0]).payload).toEqual([17,58,0,...encodeU14(2080),1]);expect(await c.presetLabel(3071)).toMatchObject({engine:5,name:'High ID sound'});const folders=await c.presetFolders();expect(folders).toHaveLength(32);expect(folders[31]).toEqual({index:31,name:'Glass',mask:0x80000000});}finally{c.close();}});

it('keeps completed saves distinct from missing table, attack and Strings recordings',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);
 const reply=(phase:number,error:number)=>[17,2,phase,1,...encodeU14(0),1,100,0,0,0,0,1,...encodeU21(0),...encodeU21(0),2,0,...encodeU14(4096),32,...encodeU21(8000),error,0,0];
 t.catalogReplies=[reply(2,7),reply(3,5),reply(3,8),reply(3,9)];
 try{
  await expect(c.presetCatalog(1)).resolves.toMatchObject({phase:2,error:7});
  for(const message of ['wavetable is missing','attack recording','SkyBow recording'])
   await expect(c.presetCatalog(1)).rejects.toThrow(message);
 }finally{c.close();}
});

it('reads wavetable catalog slots above the original three groups',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t);
 t.catalogReplies=[[17,2,2,0,...encodeU14(4095),1,100,8,0,0,0,0,...encodeU21(0),...encodeU21(0),7,31,...encodeU14(4096),32,...encodeU21(8000)]];
 try{
  expect(deviceEngineBase(7)).toBe(3072);
  expect(await c.presetCatalog(0,4095,1)).toMatchObject({slot:4095,engine:7,capacity:4096});
  expect(await c.presetLabel(4095)).toMatchObject({engine:7});
 }finally{c.close();}
});

it('keeps device library controls disabled while the parent is busy',()=>{const t=new Transport(),c=new PhysicalSynthClient(t);const html=renderToStaticMarkup(createElement(DevicePresetLibrary,{client:c,library:{catalog:undefined,favorites:[],reading:'',problem:'',refresh:async()=>{},read:async()=>undefined,refreshFavorites:async()=>{}},medium:0,onMedium:()=>{},busy:true,run:()=>{},onLoad:async()=>{},onLoadFavorite:async()=>{},onCopy:async()=>{},onReplace:async()=>{},onDelete:async()=>{},onOrganize:()=>{},onFavorite:async()=>{},onUnfavorite:async()=>{}}));expect(html).toContain('aria-busy="true"');expect(html).toMatch(/<select[^>]*disabled=""/);c.close();});
it('explains HexBoard saves beyond 32 folders or 32 presets per folder',()=>{const folders=Array.from({length:32},(_,i)=>({index:i,name:`F${i}`,mask:i===3?0xffffffff:1}));expect(deviceFolderProblem(folders,'F3')).toMatch(/32 presets/);expect(deviceFolderProblem(folders,'F4')).toBeUndefined();expect(deviceFolderProblem(folders,'New')).toMatch(/32 folders/);expect(deviceFolderProblem(folders.map(f=>f.index===31?{...f,mask:0}:f),'New')).toBeUndefined();});

it('reveals cached names top to bottom while a folder is still loading, without repeated reads',async()=>{
 const t=new Transport(),c=new PhysicalSynthClient(t),mask=0x80000009,seen:{polls:number;ids:number[]}[]=[];
 const packet=(phase:number,progress:number)=>[17,2,phase,0,...encodeU14(2048),2,progress,...Array.from({length:5},(_,i)=>Math.floor(mask/2**(7*(4-i)))%128),...encodeU21(0),...encodeU21(0),5,0,...encodeU14(3072),32,...encodeU21(8000)];
 t.catalogReplies=[packet(1,8),packet(1,11),packet(2,100)];
 try{await c.browsePresetFolder(2048,2,()=>{},rows=>seen.push({polls:t.sent.filter(p=>decodePresetSyncFrame(p).payload[1]===57).length,ids:rows.map(r=>r.id)}));
 expect(seen).toEqual([{polls:0,ids:[2048]},{polls:1,ids:[2048,2051]},{polls:2,ids:[2048,2051,2079]}]);
 expect(t.sent.map(p=>decodePresetSyncFrame(p).payload).filter(p=>p[1]===59).map(p=>p.slice(2))).toEqual([encodeU14(2048),encodeU14(2051),encodeU14(2079)]);
 }finally{c.close();}
});

it('recovers an abandoned table upload when returning to Basic Shapes',async()=>{const transport=new Transport();transport.tableCandidate=true;transport.tableAudioActive=true;const client=new PhysicalSynthClient(transport,undefined,true);try{await client.selectWavetableTable(0);expect(transport.tableCandidate).toBe(false);expect(transport.sent.map(x=>decodePresetSyncFrame(x).payload[1]).slice(-2)).toEqual([76,77]);}finally{client.close();}});

it('offers only playable contacts while retaining earlier contact IDs and pickup choices',()=>{
 const parameters=[...initialPreset.parameters];
 parameters[8]=16384;parameters[26]=20000;parameters[27]=0xd508;
 vi.stubGlobal('window',{localStorage:{getItem:(key:string)=>key.endsWith('draft.v1')?JSON.stringify({...initialPreset,parameters}):'[]'}});
 try{
   const html=renderToStaticMarkup(createElement(PhysicalSynthEditor));
   expect(html).not.toContain('sample-access');
   const boxes=Array.from(html.matchAll(/id="sky-(\w+)"/g),m=>m[1]);
   expect(boxes).toEqual(['exciter','string','partner','touch','contact','pickups','drive','body']);
   expect(html.indexOf('id="sky-exciter"')).toBeGreaterThan(html.indexOf('class="sky-stage"'));
   expect(html.indexOf('class="expression-panel')).toBeGreaterThan(html.indexOf('class="engine-side"'));
   const tabs=html.split('aria-label="Contact mode">')[1].split('</div>')[0];
   expect(tabs).toContain('Mute');
   expect(tabs).toContain('Marbles');
   expect(tabs).toContain('Rattle');
   expect(tabs).not.toContain('Bounce');
   expect(html).toMatch(/Legacy .*Bounce/);
   expect(html).toMatch(/aria-pressed="true"[^>]*>Pickup<\/button>/);
   expect(html).toMatch(/aria-pressed="true"[^>]*><svg(?:(?!<\/button>).)*Octave<\/button>/);
   expect(html).not.toContain('>Original</button>');
 }finally{vi.unstubAllGlobals();}
});

it('offers one freely routable fine pitch knob for the string and recalls both modulation banks in cents',()=>{
 const display=(preset:typeof initialPreset)=>{
  vi.stubGlobal('window',{localStorage:{getItem:(key:string)=>key.endsWith('draft.v1')?JSON.stringify(preset):'[]'}});
  try{return renderToStaticMarkup(createElement(PhysicalSynthEditor));}
  finally{vi.unstubAllGlobals();}
 };
 const html=display(initialPreset);
 const labels=Array.from(html.matchAll(/class="source-dot"[^>]*><\/span>([^<]+)/g),m=>m[1]);
 expect(labels.slice(0,13)).toEqual(['Velocity','Pressure','Release','X tilt','Y tilt','Env 1','LFO 1','Env 2','LFO 2','Joystick','Expression','Mod Spring','Key tracking']);
 expect(html.match(/data-mod-target="33"/g)).toHaveLength(1);
 expect(html).toMatch(/id="sky-string".*data-mod-target="33"[^>]+data-modulatable="true"[^>]*><strong>Fine<\/strong>/);
 expect(html).not.toMatch(/Global pitch bend|(?:LFO|Env) [12] to String Fine/);
 for(const source of [5,6,10,11]){
   const name=physicalSources[source];
   expect(html).toContain('aria-label="'+name+' settings"');
   expect(routeDepth(initialPreset,pitchTarget,source)).toBe(0);
   const patch=physicalPresetFromUnknown(routePatch(initialPreset,pitchTarget,source,source%2?-32768:4096));
   const recalled=display(patch);
   expect(recalled).toContain(name+' → String Fine '+(source%2?'-100¢':'+12.5¢'));
 }
});

it("keeps Coarse routes when opening pre-resonance SkyBow sounds and bounds the new selectors",()=>{
  const m=defaultModulation();
  m.settings[169]=12345;
  expect(validateModulation({...m,settings:m.settings.slice(0,180)})).toEqual(m);
  expect(validateModulation({...m,settings:m.settings.slice(0,173)})).toEqual(m);
  expect(validateModulation({...m,settings:m.settings.slice(0,176)})).toEqual(m);
  m.settings.splice(173,7,7,4,3,4800,100,100,200);
  expect(validateModulation(m).settings.slice(173,180)).toEqual([7,4,3,4800,100,100,200]);
  for(const id of [173,174,175,176,177,178,179]){
    const settings=[...m.settings];
    settings[id]++;
    expect(()=>validateModulation({...m,settings})).toThrow();
  }
});

it('loads SkyBow detail depths and ranges with bounded USB writes and clears stale rows',async()=>{
 const t=new Transport(),client=new PhysicalSynthClient(t);
 const m=defaultModulation();
 m.settings[174]=289;
 m.settings[181]=34000;
 m.settings[289]=46000;
 m.settings[291]=64;
 try{
   await client.setModulation(m);
   expect(t.modulation).toEqual(m);
   expect(t.sent.every(bytes=>bytes.length<=768)).toBe(true);
   expect(t.sent.map(decodePresetSyncFrame).filter(f=>f.payload[1]===18)).toHaveLength(3);
   await client.setModulation(defaultModulation());
   expect(t.modulation).toEqual(defaultModulation());
 }finally{client.close();}
});
