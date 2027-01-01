import {PresetSyncClient} from '../../midi/presetSyncClient.ts';
import {factorySoundSets,factorySoundsGiven} from '../../factorySounds/sets.ts';
import {matrixWords,validateMatrix} from './physicalMatrixData.ts';
import {fxSourceIds,fxTargetIds,fxSourceCount,fxDelay} from './schema.ts';
import { pagedLimits, residentLimits } from "./sampler/limits.mjs";
import {type TuningGrid} from './wavetableIntervals.ts';
import {SerialAudioUpload} from "./serialAudioUpload.ts";
import {publishMeter} from './outputMeter.ts';
import {bakedSound,isPhysicalPreset,isWavetablePreset,presetEngine,storedPreset,type SoundPreset} from './presetLibrary.ts';
import {presetTable,tableReference} from './wavetable/library.ts';
import {samePhysicalSound} from './physicalHistory.ts';
import {SynthRequestCancelledError, TransferCancelledError} from "./requestError.ts";
import {defaultMono,validateMono,type MonoConfig} from './mono.ts';
import {physicalCost} from "./dspBudget.ts";
import {defaultPerformance,publishPerformanceState,publishPerformanceVelocity,performanceWords,performanceFromWords,type PerformanceConfig,type PerformanceState} from './performanceSchema.ts';
import {decodeJiState,publishJi,type JiEdit,type JiState} from './dynamicJi.ts';
import {defaultJi,encodeJi,sameJi} from './jiSettings.mjs';
import {prepareEstimate,engineNames} from "./loadTiming.ts";
import {P as WavetableParameter,attackCrc,tableCrc,wavetablePreset,wavetableEngine,wavetableSchema,maxWordCount,wavetableWords,wavetableFromWords,validWavetable,routeKey,wordCount as wavetableWordCount,type WavetablePatch,type WavetablePreset} from './wavetableSchema.ts';
import {fromPhysical,validWord} from './modulation.ts';
import type {SynthProgress} from './progress.ts';
import type { MidiTransport } from "../../midi/types.ts";
import { decodePresetSyncFrame, encodeDefaultPresetSyncFrame, encodeU14, encodeU21, decodeU14, decodeU21 } from "../../protocol/index.ts";
import {extensions,keyRoutes,partnerAlone,partnerPan,panCentre,pitchWords} from "./modSpring.ts";
import { delayFxSchema, sidesFxSchema, delayUsesSides, delayUsesPart, delayPingPongWhole, fxDelayRow2, delayPingPong,
  physicalPresetFromUnknown, contourWord, contourRoutes, singleModulationSettingCount, previousModulationSettingCount, coarseSettingCount, stringSettingCount, detailSettingCount, partnerSettingCount, tuningSettingCount, followSettingCount, panSettingCount, panRouteSettingCount, modulationSettingCount, defaultSample, defaultSampleLoop, validateSample, type SampleLoop, type SampleExciter, defaultModulation, validateModulation, type ModulationSources, defaultFx, validateFx, roomFxSchema, fxSlotCount, fxRowCount, fxRouteCount, type FxRack, type PhysicalPreset, type PhysicalVelocityEngine, encodeLogPitchHz } from "./schema.ts";

/** missing: a recalled sound plays without its table (bit 0) or attack recording (bit 1), which the board does not hold. */
/** The names a sound's table and attack go by on the board, each with the CRC32 it names. */
export interface BoardAssetNames {tableCrc:number;attackCrc:number;table:string;attack:string}
export interface PresetCatalogState {phase:number;action:number;error?:number;awaiting?:boolean;missing?:number;slot:number;medium:0|1|2;progress:number;mask:number;elapsedMs:number;maxSliceUs:number;engine:number;folder:number;capacity:number;folderCapacity:number;heapMin:number}
export interface DevicePresetFolder {index:number;name:string;mask:number}
export interface DevicePresetLabel {engine:number;favorite:boolean;name:string;folder:string}
/** Shared HexBoard favorites: at most 32 across every engine and storage medium. */
export interface DeviceFavorite {slot:number;medium:1|2;engine:number;name:string}
export const deviceFavoriteLimit=32;
const presetErrors:Record<number,string>={2:'That HexBoard folder already holds 32 presets. Choose another folder.',3:'The HexBoard already has 32 folders for this engine. Choose an existing folder with space.',4:'The HexBoard already has 32 favorites. Remove one before adding another.',5:'The wavetable is missing or corrupt on the HexBoard. Copy the prepared table to its SD card and retry.',
  8:'The wavetable attack recording is unavailable. Copy the attack to the HexBoard and retry.',
  9:'The SkyBow recording is unavailable. Restore the recording and retry.'};
// 128-byte catalog label: engine/favorite bytes, then UTF-8 name and folder.
function presetLabelBytes(engine:number,label:Omit<DevicePresetLabel,'engine'>){
 const bytes=new Uint8Array(128);bytes[8]=engine;bytes[9]=+label.favorite;
 const write=(text:string,offset:number,capacity:number)=>{const encoded=new TextEncoder().encode(text);if(encoded.length>=capacity)throw Error(`Device preset name or folder is too long (${capacity-1} UTF-8 bytes maximum).`);bytes.set(encoded,offset);};write(label.name,12,76);write(label.folder,88,40);
 return Array.from(bytes).flatMap(v=>[v>>7,v&127]);
}
export interface SamplerInstrument {id:number;name:string;bytes:number}
export function decodeSamplerLibrary(p:number[],first:number):SamplerInstrument[]{
 if(first<0||first>=16384||first%8192>1052||first%4||p.length!==292||p[0]!==17||decodeU14(p.slice(1,3))!==first||p[3]!==4)throw Error('Invalid sampler library page.');
 const raw=Uint8Array.from({length:144},(_,i)=>{if(p[4+i*2]>1||p[5+i*2]>127)throw Error('Invalid sampler directory byte.');return p[4+i*2]*128+p[5+i*2];});const v=new DataView(raw.buffer),entries:SamplerInstrument[]=[];
 for(let i=0;i<4;i++){const bytes=v.getUint32(i*36+32,true),nameBytes=raw.slice(i*36,i*36+32),end=nameBytes.indexOf(0),text=nameBytes.slice(0,end<0?32:end);if(end>=0&&nameBytes.slice(end).some(Boolean)||text.some(c=>c<32||c>126)||bytes&&(!text.length||bytes%512||bytes<512||bytes>0x40000000)||!bytes&&text.length)throw Error('Invalid sampler instrument entry.');if(bytes)entries.push({id:first%8192>=1024?first%8192-1024+i:first+i+2,name:new TextDecoder().decode(text),bytes});}
 return entries;
}
export interface SamplerLoadingState {phase:0|1|2|3;voices:number;ready:number;total:number;loadedBytes:number;totalBytes:number;streaming?:boolean;source?:number;session?:number}
export function decodeSamplerLoading(p:number[]):SamplerLoadingState {
  if((p.length!==18&&p.length!==20&&p.length!==23)||p[0]!==17||p[1]>3||p[17]>1)throw Error('Invalid sampler loading response.');
  const source=p.length>=20?decodeU14(p.slice(18,20)):undefined;
  if(source!==undefined&&(source>=16384||source%8192>1025||source===8193))throw Error('Invalid sampler source.');
  const state={phase:p[1] as 0|1|2|3,voices:p[2],ready:decodeU14(p.slice(3,5)),total:decodeU14(p.slice(5,7)),loadedBytes:p.slice(7,12).reduce((a,b)=>a*128+b,0),totalBytes:p.slice(12,17).reduce((a,b)=>a*128+b,0)};
  if(state.total>(p[17]?pagedLimits.recordings:residentLimits.recordings)||state.ready>state.total||state.loadedBytes>state.totalBytes||state.totalBytes>0x40000000||state.voices>(p[17]?pagedLimits.held:residentLimits.held)||state.phase===0&&(state.voices||state.ready||state.total||state.loadedBytes||state.totalBytes)||(state.phase===1||state.phase===3)&&(!state.total||!state.totalBytes||(state.voices<1||state.voices>4))||state.phase===2&&(!state.total||state.ready!==state.total||state.loadedBytes!==state.totalBytes||state.voices<1))throw Error('Invalid sampler loading progress.');
  return {...state,streaming:!!p[17],source,session:p.length===23?decodeU21(p.slice(20,23)):undefined};
}
export interface PhysicalState { state: "stopped" | "playing" | "loading"; instrument: number; bend: number; preset: PhysicalPreset }
export function decodePhysicalState(payload: number[]): PhysicalState {
  if (payload.length !== 403 || payload[0] !== 17 || payload[1] > 2 || payload[2] > 7)
    throw Error("Unsupported physical synth response. Update Advanced main firmware for preset velocity engines.");
  const bend = (decodeU21(payload.slice(3, 6)) - 131072) / 65536;
  if (bend < -2 || bend > 2) throw Error("Invalid pitch bend state.");
  const parameters = Array.from({ length: 33 }, (_, i) => decodeU21(payload.slice(6 + i * 3, 9 + i * 3)));
  const routes = Array.from({ length: 99 }, (_, i) => decodeU21(payload.slice(105 + i * 3, 108 + i * 3)) - 65536);
  return { state: (["stopped", "playing", "loading"] as const)[payload[1]], instrument: payload[2], bend,
    preset: physicalPresetFromUnknown({ format: "hexboard.physical.v26",sample:defaultSample(),modulation:defaultModulation(),effects:defaultFx(),tiltRoutes:Array(66).fill(0), name: "Device RAM", parameters, routes, velocityEngine: payload[402] }) };
}
export interface ControllerState {play:boolean;pedal:number;invert:boolean;minimum:number;maximum:number;tip:number;ring:number;valid:boolean;sustain:boolean;armed:boolean;expression:number;modulation:number}
export interface MotionState {detected:boolean;valid:boolean;tiltX:number;tiltY:number;tiltRoutes:number[];rock:number}
export function decodeMotion(p:number[]):MotionState {if(p.length!==210||p[0]!==17||p[1]>1||p[2]>1)throw Error("Unsupported motion response. Update Advanced firmware.");const x=decodeU21(p.slice(3,6)),y=decodeU21(p.slice(6,9)),routes=Array.from({length:66},(_,i)=>decodeU21(p.slice(9+i*3,12+i*3))-65536),rock=decodeU21(p.slice(207,210));if(x>65534||y>65534||rock>65534||routes.some(v=>v<-65536||v>65536)||[8,21,27,31].some(id=>routes.slice(id*2,id*2+2).some(Boolean)))throw Error("Invalid motion state.");return {detected:!!p[1],valid:!!p[2],tiltX:(x-32767)/32767,tiltY:(y-32767)/32767,tiltRoutes:routes,rock:(rock-32767)/32767};}
export interface PhysicalExpression { /** Output meter: loudest output and lowest limiter gain since the previous read, 0…1. */peak?:number;limiter?:number; tiltX?:number;tiltY?:number;/** Largest Mod Spring motion (Rock, or Shake when the sound's spring follows it) since the previous read, −1…1. */rock?:number;keyTracking?:number;motionValid?:boolean;motionDetected?:boolean; key: number | null; held: boolean; velocity: number; pressure: number; release: number }
/** The board sends each meter value as the top half of a non-negative float
 * (sign, exponent and seven bits of mantissa), which it can keep and compare
 * without converting. Steps are under 0.1 dB. */
export function meterValue(half: number) {
  const value = new Float32Array(new Uint32Array([half * 65536]).buffer)[0];
  return Number.isFinite(value) && value > 0 ? value : 0;
}
export function decodePhysicalExpression(p: number[]): PhysicalExpression {
  if ((p.length!==15&&p.length!==18) || p[0] !== 17) throw Error("Invalid expression response. Update Advanced firmware for the output meter.");
  const key = decodeU14(p.slice(1, 3)), pressure = decodeU21(p.slice(5, 8)), peak = decodeU21(p.slice(9, 12)), limiter = decodeU21(p.slice(12, 15));
  if ((key > 132 && key !== 16383) || p[3] > 1 || p[4] > 127 || p[8] > 127 || pressure > 65535 || peak > 65535 || limiter > 65535)
    throw Error("Invalid expression response.");
  const rawTrack=p.length===18?decodeU21(p.slice(15,18)):32767;
  if(rawTrack>65534)throw Error('Invalid key tracking response.');
  return { ...(p.length===18?{keyTracking:(rawTrack-32767)/32767}:{}),key: key === 16383 ? null : key, held: Boolean(p[3]), velocity: p[4], pressure, release: p[8], peak: Math.min(4, meterValue(peak)), limiter: Math.min(1, meterValue(limiter)) };
}
// Sixteen-bit words in seven-bit bytes, the first word's high bits first and
// the last byte padded with zeros: 16 bits take 16/7 bytes instead of three.
export function packWords16(words:number[]):number[]{
  const out:number[]=[];let acc=0,bits=0;
  for(const word of words){acc=(acc<<16)|(word&0xffff);bits+=16;while(bits>=7){bits-=7;out.push((acc>>>bits)&127);}acc&=(1<<bits)-1;}
  if(bits)out.push((acc<<(7-bits))&127);
  return out;
}
export function unpackWords16(bytes:number[],count:number):number[]{
  const out:number[]=[];let acc=0,bits=0,at=0;
  for(let i=0;i<count;i++){while(bits<16){acc=(acc<<7)|(bytes[at++]&127);bits+=7;}bits-=16;out.push((acc>>>bits)&0xffff);acc&=(1<<bits)-1;}
  return out;
}
// Order bytes; then the values and the volume steps, packed as above; then
// the global routes as 3-byte U21. Packed, a rack write stays within the 750
// bytes the board receives whole (Advanced src/app/web_control.cpp).
const fxWordsAt=1+fxSlotCount,fxWordCount=fxRowCount*4+16,fxRoutesAt=fxWordsAt+Math.ceil(16*fxWordCount/7),fxBytes=fxRoutesAt+fxRouteCount*3;
/** A rack write as it travels: its nine-byte frame, version and operation, the rack, and the schema tag. */
export const fxWriteFrameBytes=9+2+(fxBytes-1)+1;
// Firmware up to 1.0.7 (schema 22) has no Delay: fourteen value rows and
// twenty targets, every value and step a 3-byte U21. A rack read from it gains
// the Delay's defaults (validateFx); a write leaves the Delay's rows and
// targets out.
export const legacyFxSchema=22;
const legacyRows=14,legacyRoutes=20*fxSourceCount,legacyStepsAt=fxWordsAt+legacyRows*4*3,legacyRoutesAt=legacyStepsAt+16*3,legacyFxBytes=legacyRoutesAt+legacyRoutes*3;
const u21At=(payload:number[],at:number)=>decodeU21(payload.slice(at,at+3));
/** The rack as firmware up to 1.0.7 takes it. It cannot hold the Delay. */
export function encodeLegacyFx(f:FxRack):number[]{
  if(f.order.includes(fxDelay))throw Error("Update Advanced firmware for the Delay.");
  return [...f.order,...Array(fxSlotCount-f.order.length).fill(0),...f.values.slice(0,legacyRows).flat().flatMap(encodeU21),...f.steps.flatMap(encodeU21),...f.routes!.slice(0,legacyRoutes).flatMap(v=>encodeU21(v+65536)),legacyFxSchema];
}
export function decodeFx(payload:number[]): FxRack {
  const legacy=payload.length===legacyFxBytes&&payload[0]===legacyFxSchema;
  if(!legacy&&(payload.length!==fxBytes||(payload[0]!==roomFxSchema&&payload[0]!==sidesFxSchema&&payload[0]!==delayFxSchema)))throw Error("Unsupported FX response. Update Advanced firmware.");
  const padded=payload.slice(1,fxWordsAt), end=padded.indexOf(0);
  if(end>=0 && padded.slice(end).some(id=>id!==0))throw Error("Invalid effect order.");
  if(legacy)return validateFx({room:true,order:padded.filter(Boolean),steps:Array.from({length:16},(_,i)=>u21At(payload,legacyStepsAt+i*3)),
    routes:Array.from({length:legacyRoutes},(_,i)=>u21At(payload,legacyRoutesAt+i*3)-65536),values:Array.from({length:legacyRows},(_,i)=>Array.from({length:4},(_,j)=>u21At(payload,fxWordsAt+(i*4+j)*3)))});
  const words=unpackWords16(payload.slice(fxWordsAt,fxRoutesAt),fxWordCount);
  return validateFx({room:true,steps:words.slice(fxRowCount*4),order:padded.filter(Boolean),routes:Array.from({length:fxRouteCount},(_,i)=>decodeU21(payload.slice(fxRoutesAt+i*3,fxRoutesAt+3+i*3))-65536),values:Array.from({length:fxRowCount},(_,i)=>words.slice(i*4,i*4+4))});
}
export function decodeModulation(payload:number[]):ModulationSources {
  const n=(payload.length-1)/3-66;if(![singleModulationSettingCount,previousModulationSettingCount,coarseSettingCount,stringSettingCount,detailSettingCount,contourWord,contourRoutes,keyRoutes,extensions,partnerSettingCount,tuningSettingCount,followSettingCount,panSettingCount,panRouteSettingCount,modulationSettingCount].includes(n)||payload[0]!==17)throw Error("Update Advanced firmware for Mod Spring.");
  return validateModulation({settings:Array.from({length:n},(_,i)=>decodeU21(payload.slice(1+i*3,4+i*3))),routes:Array.from({length:66},(_,i)=>decodeU21(payload.slice(1+3*n+i*3,4+3*n+i*3))-65536)});
}
export {sampleChecksum} from './sampleEditing.ts';
import {sampleChecksum} from './sampleEditing.ts';
import {attackEncoding,attackWordCount,attackId,hasAttackAudio,validateAttack,type AttackSample,type AttackEncoding,type WavetableAttack} from './wavetableAttack.ts';
import {getAsset} from './assets/store.ts';
import {attackSample,type Asset} from './assets/assets.ts';
import {BoardChange,decodeRecord,encodeRecord,idBytes,kindCode,nameBytes,recordBytes,type BoardAsset} from './assets/board.ts';
interface SampleMeta{loop:SampleLoop;enabled:boolean;gain:number;direct:number;length:number;busy:boolean;crc:number}
function decodeSample(p:number[]):SampleMeta {if(p.length!==27||p[0]!==17||p[1]>1||p[8]>1)throw Error("Invalid sample response.");const gain=decodeU21(p.slice(2,5)),length=decodeU21(p.slice(5,8)),crc=p.slice(9,14).reduce((a,b)=>a*128+b,0);if(gain>65535||length>64000||crc>0xffffffff)throw Error("Invalid sample response.");const direct=decodeU21(p.slice(14,17));if(direct>65535)throw Error("Invalid sample attack mix.");const loop={mode:p[17] as 0|1|2,start:decodeU21(p.slice(18,21)),end:decodeU21(p.slice(21,24)),crossfade:decodeU21(p.slice(24,27))};if(loop.mode>2||loop.end>length||loop.crossfade>3200||loop.crossfade===1||(loop.mode===0?(loop.start!==0||loop.end!==0||loop.crossfade!==0):(loop.end-loop.start<160||loop.crossfade*2>loop.end-loop.start)))throw Error("Invalid sample loop response.");return {loop,enabled:!!p[1],gain,direct,length,busy:!!p[8],crc};}
const u32=(v:number)=>Array.from({length:5},(_,i)=>Math.floor(v/2**(7*(4-i)))%128);
const jiPairs=(ji:Parameters<typeof encodeJi>[0])=>Array.from(encodeJi(ji)).flatMap(v=>[v>>7,v&127]);
const jiRefused='The HexBoard did not take that Dynamic JI change. Try again.';
let nextTransaction = 1000;
/** The board refuses to read its playing settings while it starts or loads a sound. */
export const boardBusy="The board is busy loading a sound. Try again in a moment.";
export class PhysicalSynthClient {
  private tail: Promise<unknown> = Promise.resolve();
  private closed = false;
  private fx = defaultFx();
  private sample=defaultSample();private sampleCrc=0;
  // DAC driver startup takes 1.6 s; a short preview must begin afterward.
  private previewNeedsStartup=true;
  private matrix?:number[];
  private matrixSupport?:boolean;
  private modulation = defaultModulation();
  private settingCount?:number;
  // The rack schema the board last answered with: 22 up to firmware 1.0.7, which has no Delay.
  private fxSchema?:number;
  get supportsDelay(){return this.fxSchema===undefined||this.fxSchema>legacyFxSchema;}
  /** Ping-pong R, Offset and Right side: firmware after 1.0.8. */
  get supportsDelaySides(){return this.fxSchema===undefined||this.fxSchema>delayFxSchema;}
  /** Ping-pong part of the way: firmware after 1.0.10. */
  get supportsPingPongAmount(){return this.fxSchema===undefined||this.fxSchema>sidesFxSchema;}
  get supportsCoarse(){return this.settingCount===undefined||this.settingCount>=coarseSettingCount;}
  get supportsStringModes(){return this.settingCount===undefined||this.settingCount>=stringSettingCount;}
  get supportsStringDetails(){return this.settingCount===undefined||this.settingCount>=detailSettingCount;}
  get supportsDetailRoutes(){return this.settingCount===undefined||this.settingCount>=contourWord;}
  get supportsShapes(){return this.settingCount===undefined||this.settingCount>=contourRoutes;}
  get supportsContourRoutes(){return this.settingCount===undefined||this.settingCount>=keyRoutes;}
  get supportsKeyTracking(){return this.settingCount===undefined||this.settingCount>=extensions;}
  get supportsPartnerControls(){return this.settingCount===undefined||this.settingCount>=partnerSettingCount;}
  get supportsIndependentTuning(){return this.settingCount===undefined||this.settingCount>=tuningSettingCount;}
  get supportsFollowString(){return this.settingCount===undefined||this.settingCount>=followSettingCount;}
  get supportsPartnerPan(){return this.settingCount===undefined||this.settingCount>=panSettingCount;}
  /** Any source can move Pan. */
  get supportsPanRoutes(){return this.settingCount===undefined||this.settingCount>=panRouteSettingCount;}
  /** Partner can be wide by itself. */
  get supportsPartnerWidth(){return this.settingCount===undefined||this.settingCount>=modulationSettingCount;}
  /** Velocity, Pressure, Release, tilt and Mod Spring can move Volume. */
  get supportsVolumeRoutes(){return this.supportsPartnerPan;}
  private async supportedSettings(m:ModulationSources){
    if(this.settingCount===undefined)await this.request<ModulationSources>(16);
    const count=this.settingCount??modulationSettingCount;
    if(count<modulationSettingCount){
      const defaults=defaultModulation().settings;
      if(m.settings.slice(panRouteSettingCount).some((v,i)=>v!==defaults[panRouteSettingCount+i]))throw Error("Update Advanced firmware for Partner Width.");
      if(count<panRouteSettingCount&&m.settings.slice(panSettingCount).some((v,i)=>v!==defaults[panSettingCount+i]))throw Error("Update Advanced firmware to modulate Pan.");
      if(count<panSettingCount&&m.settings[partnerPan]!==panCentre)throw Error("Update Advanced firmware to pan String and Partner apart.");
      if(count<followSettingCount&&m.settings[partnerAlone])throw Error("Update Advanced firmware to let Partner keep its own pitch.");
      if(count<tuningSettingCount&&m.settings.slice(partnerSettingCount).some((v,i)=>v!==defaults[partnerSettingCount+i]))throw Error("Update Advanced firmware for Position and Partner Fine.");
      if(count<partnerSettingCount&&m.settings.slice(extensions).some((v,i)=>v!==defaults[extensions+i]))throw Error("Update Advanced firmware for Partner and Hold.");
      if(count<extensions&&m.settings.slice(keyRoutes).some((v,i)=>v!==defaults[keyRoutes+i]))throw Error("Update Advanced firmware for Key tracking.");
      if(count===contourRoutes&&m.settings.slice(count).some((v,i)=>v!==defaults[count+i]))throw Error("Update Advanced firmware to modulate Contour.");
      if(count===contourWord&&m.settings.slice(count,contourRoutes).some(Boolean))throw Error("Update Advanced firmware for custom resonance and dispersion.");
      if(count<contourWord&&m.settings[174]>4||count===detailSettingCount&&m.settings.slice(count).some((v,i)=>v!==defaults[count+i]))throw Error("Update Advanced firmware for string ratios and modulation.");
      if(count===stringSettingCount&&(m.settings[173]>2||m.settings[174]>3||m.settings.slice(count).some((v,i)=>v!==defaults[count+i])))
        throw Error("Update Advanced firmware to use extended SkyBow controls.");
      if(m.settings.some((v,i)=>i>=count&&v!==defaults[i]))
        throw Error(count===coarseSettingCount?"Update Advanced firmware to change harmonic touch, coupled strings and pickups.":count===singleModulationSettingCount?"Update Advanced firmware to load the second envelope and LFO.":"Update Advanced firmware to use Offset in SkyBow's String.");
    }
    return m.settings.slice(0,count);
  }
  private mono=defaultMono();
  private controllerRoutes:number[]=Array(66).fill(0);
  private motion:MotionState={detected:false,valid:false,tiltX:0,tiltY:0,tiltRoutes:Array(66).fill(0),rock:0};
  private aborts=new Set<() => void>();
  private serialUpload?:SerialAudioUpload;
  async enableFastUploads(){this.serialUpload=await SerialAudioUpload.choose();}
  /** Uses the port the player allowed on an earlier visit; false when there is none to use. */
  async resumeFastUploads(){const allowed=await SerialAudioUpload.allowed();if(allowed)this.serialUpload=allowed;return !!allowed;}
  disableFastUploads(){this.serialUpload?.cancel();this.serialUpload=undefined;}
  get fastUploads(){return !!this.serialUpload;}
  async fastUploadsReady(){return !!await this.serialUpload?.ready();}
  private transferCancelled=false;
  /** Stops the sound being sent. The send then fails with TransferCancelledError. */
  cancelTransfer(){this.transferCancelled=true;this.serialUpload?.cancel();}
  assetMedium: "sd"|"flash"="sd";
  setAssetMedium(medium:"sd"|"flash"){this.assetMedium=medium;}
  assetStorage(medium=this.assetMedium,format=false){return this.request<{freeBytes:number;totalBytes:number}>(80,[+(medium==="flash"),+format]);}
  constructor(private transport: MidiTransport,onProgress?:(progress?:SynthProgress)=>void,private advanced=false) {
    this.onProgress=(value?:SynthProgress)=>{onProgress?.(value);this.boardProgress(value);};
  }
  private onProgress:(progress?:SynthProgress)=>void;
  // The board's display shows long work too (Advanced: request 97): at most a
  // few reports a second, repeated while a slow step runs, so the player sees
  // why the board is not playing. Unanswered reports are harmless.
  private shown?:{label:string;done:number;total:number};private shownAt=0;private shownTimer?:ReturnType<typeof setInterval>;
  boardProgress(value?:SynthProgress){
    if(!this.advanced||this.closed)return;
    if(!value){if(this.shown){this.shown=undefined;clearInterval(this.shownTimer);this.shownTimer=undefined;this.sendProgress('',0,0);}return;}
    const measured=Number.isFinite(value.total)&&value.total!>0,estimated=value.startedAt!==undefined&&value.expectedMs!==undefined;
    const total=measured?Math.round(value.total!):100;
    const done=measured&&Number.isFinite(value.completed)?Math.round(Math.max(0,Math.min(total,value.completed!))):estimated?Math.min(99,Math.round((Date.now()-value.startedAt!)/value.expectedMs!*100)):0;
    const label=value.label.replace(/[^\x20-\x7e]/g,c=>c==='…'?'':c==='“'||c==='”'?'"':' ').trim().slice(0,21);
    const changed=!this.shown||this.shown.label!==label;this.shown={label,done,total};
    if(changed||done===total||Date.now()-this.shownAt>=250)this.sendProgress(label,done,total);
    this.shownTimer??=setInterval(()=>{if(this.shown&&Date.now()-this.shownAt>=1500)this.sendProgress(this.shown.label,this.shown.done,this.shown.total);},500);
  }
  private sendProgress(label:string,done:number,total:number){
    this.shownAt=Date.now();
    const u21=(v:number)=>[v>>14&127,v>>7&127,v&127];
    void this.rpc(97,[...u21(Math.min(done,2097151)),...u21(Math.min(total,2097151)),...Array.from(label,c=>c.charCodeAt(0)&127)]).catch(()=>undefined);
  }
  close() { clearInterval(this.shownTimer); this.closed = true; this.serialUpload?.cancel();for(const abort of this.aborts)abort(); }
  deviceSoundLoad(){return this.request<{revision:number;engine:number;name:string}>(93);}
  async loadWavetableSound(preset: WavetablePreset){
    await this.stopAndWait();
    const crc=tableCrc(preset);
    try{await this.selectWavetableTable(crc);}
    catch(error){const table=await presetTable(crc,preset.table?.id);if(!table)throw error;await this.selectWavetableTable(crc,table.prepared);}
    await this.setWavetableAttack(preset.attack);
    await this.effects({...preset.effects,order:[],routes:preset.effects.routes?.map(()=>0)});
    await this.monoSettings(preset.mono);
    await this.applyWavetable(preset);
    await this.nameWavetableAssets(preset).catch(()=>undefined);
    await this.effects(preset.effects);
  }
  async recallPerformance(sound:SoundPreset){
    const config=sound.performance??defaultPerformance();
    await this.velocityEngine(sound.velocityEngine??0);
    publishPerformanceVelocity(sound.velocityEngine??0);
    publishPerformanceState(await this.performance(config));
    const ji=await this.dynamicJi({arrive:sound.dynamicJi??defaultJi()});if(ji)publishJi(ji);
  }
  async readSound(name:string){const state=await this.status();const performance=(await this.performance()).config,dynamicJi=(await this.dynamicJi())?.sound;if(state.instrument===wavetableEngine){
    const {patch}=await this.readWavetable(),attack=await this.readWavetableAttack(patch),effects=await this.readEffects(),mono=await this.monoSettings();
    const table=await tableReference(tableCrc(patch)).catch(()=>undefined);
    return {...wavetablePreset(name,{...patch,attack,effects,mono,table}),performance,velocityEngine:state.preset.velocityEngine,dynamicJi};
  }return {...(await this.read()).preset,name,performance,dynamicJi};}
  async presetLabel(slot:number):Promise<DevicePresetLabel>{return this.request(59,encodeU14(slot));}
  async presetFolders():Promise<DevicePresetFolder[]>{const rows:DevicePresetFolder[]=[];for(let at=0;at<32;at+=4)rows.push(...await this.request<DevicePresetFolder[]>(60,[at,4]));return rows;}
  async presetCatalog(action:number,slot=0,medium=0,progress?:(state:PresetCatalogState)=>unknown,label?:number[]):Promise<PresetCatalogState>{
    try{let state=await this.request<PresetCatalogState>(58,[action,...encodeU14(slot),medium,...(label??[])]),started=Date.now();
    while(state.phase===1){await progress?.(state);this.onProgress?.({label:action===2?'Loading preset…':(action===1||action===4)?'Saving preset…':action===6||action===9?'Updating preset…':'Reading preset library…',completed:state.progress,total:100});await new Promise(r=>setTimeout(r,25));state=await this.request<PresetCatalogState>(57);if(Date.now()-started>60000)throw Error('Preset operation timed out. Reconnect to inspect the device.');}
    await progress?.(state);this.onProgress?.();if(state.phase!==2)throw Error(presetErrors[state.error??0]??'Preset operation failed. Check storage space or the SD card; complete saved data remains recoverable.');return state;}finally{this.onProgress?.();}
  }
  /** Rename, move to another folder, or (un)favorite a stored sound without loading it. */
  relabelDevicePreset(slot:number,label:Omit<DevicePresetLabel,'engine'>,medium:number,progress?:(state:PresetCatalogState)=>void){return this.presetCatalog(6,slot,medium,progress,presetLabelBytes(2,label));}
  async presetFavorites():Promise<DeviceFavorite[]>{const rows:DeviceFavorite[]=[];let count=1;for(let at=0;at<count&&at<deviceFavoriteLimit;at+=2){const page=await this.request<{count:number;rows:DeviceFavorite[]}>(70,[at,2]);count=page.count;rows.push(...page.rows);}return rows.slice(0,count);}
  async browsePresetFolder(slot:number,medium:number,progress:(state:PresetCatalogState)=>void,names:(rows:{id:number;label:DevicePresetLabel}[])=>void,force=false){
    let next=0;const rows:{id:number;label:DevicePresetLabel}[]=[],base=Math.floor(slot/32)*32;
    return this.presetCatalog(force?5:0,slot,medium,async state=>{
      progress(state);if(state.phase!==1&&state.phase!==2)return;
      // Browse progress is floor(readyRows * 90 / 32); 95 is engine resume.
      // These labels are already in the main's cache: no extra storage reads.
      const ready=state.phase===2||state.progress>=95?32:Math.ceil(state.progress*32/90);
      let pending=0;for(;next<ready;++next)if((state.mask>>>next)&1){
        rows.push({id:base+next,label:await this.presetLabel(base+next)});
        if(++pending===3){names(rows.slice());pending=0;}
      }
      if(pending)names(rows.slice());
    });
  }
  /** Save a sound to the HexBoard without loading it. The playing sound is saved
   * directly; any other sound goes through a staged save that restores the live sound. */
  async saveDevicePreset(preset:SoundPreset,slot:number,label:Omit<DevicePresetLabel,'engine'>,medium=0,progress?:(state:PresetCatalogState)=>void,create=false){
    // Saved as it plays: the board leaves out what is bypassed too.
    const p=bakedSound(storedPreset(preset)),engine=presetEngine(p);
    const plays=await this.devicePlays(p);
    // The board saves the names the sound's assets go by, for a notice if one goes missing.
    if(plays&&isWavetablePreset(p))await this.nameWavetableAssets(p).catch(()=>undefined);
    if(plays&&(!p.performance||JSON.stringify((await this.performance()).config)===JSON.stringify(p.performance))&&
      (p.velocityEngine===undefined||p.velocityEngine===(await this.status()).preset.velocityEngine)&&await this.playsJi(p)){
      try{return await this.presetCatalog(create?4:1,slot,medium,progress,presetLabelBytes(engine,label));}
      catch(error){if(!isWavetablePreset(p)||!(error instanceof Error)||![presetErrors[5],presetErrors[8]].includes(error.message))throw error;}
    }
    return this.storeDevicePreset(p,slot,label,medium,progress,create);
  }
  /** True when the playing sound has this one's Dynamic JI settings, or the board has none. */
  private async playsJi(p:SoundPreset){const live=await this.dynamicJi();return !live||sameJi(live.sound,p.dynamicJi??defaultJi());}
  /** True when the device's current sound already equals this one. */
  async devicePlays(preset:SoundPreset){
    const p=storedPreset(preset),state=await this.status();
    if(isWavetablePreset(p)){
      if(state.instrument!==wavetableEngine)return false;
      const {patch}=await this.readWavetable();
      return JSON.stringify(wavetableWords(patch))===JSON.stringify(wavetableWords(p))&&
        JSON.stringify(await this.readEffects())===JSON.stringify(p.effects)&&JSON.stringify(await this.monoSettings())===JSON.stringify(p.mono);
    }
    if(state.instrument!==2&&state.instrument!==3)return false;const live=storedPreset((await this.read()).preset);return isPhysicalPreset(live)&&samePhysicalSound(live,p);
  }
  /** Staged save: the device holds its live sound, takes this sound's settings while
   * stopped (never its sample), writes the sample streamed from here, then restores. */
  async storeDevicePreset(preset:SoundPreset,slot:number,label:Omit<DevicePresetLabel,'engine'>,medium=0,progress?:(state:PresetCatalogState)=>void,create=false){
    const p=storedPreset(preset),engine=presetEngine(p),before=await this.status(),resume=before.state!=='stopped';
    const sharesJi=!!await this.dynamicJi(); // Asked before the save begins: the board is busy during it.
    if(resume)await this.stopAndWait();
    await this.request(71,[1]);
    try{
      this.onProgress?.({label:'Preparing preset…'});
      if(isWavetablePreset(p)){
        await this.nameWavetableAssets(p).catch(()=>undefined);
        await this.ensurePresetTable(tableCrc(p),p.table?.id);
        await this.effects({...p.effects,order:[],routes:p.effects.routes?.map(()=>0)});
        await this.monoSettings(p.mono);
        await this.setWavetableAttack(p.attack);
        await this.applyWavetable(p);
        await this.effects(p.effects);
      }else await this.apply(p,false);
      const sample=isPhysicalPreset(p)?p.sample:undefined,frames=sample?.enabled?sample.frames:[],loop=sample?.loop??defaultSampleLoop();
      const meta=[+(frames.length>0),...encodeU21(frames.length),...u32(sampleChecksum(frames)),...encodeU21(sample?.gain??32768),...encodeU21(sample?.direct??65535),loop.mode,...encodeU21(loop.start),...encodeU21(loop.end),...encodeU21(loop.crossfade)];
      let state=await this.request<PresetCatalogState>(58,[create?7:8,...encodeU14(slot),medium,...presetLabelBytes(engine,label),...meta,...(p.performance?[p.velocityEngine??0,...performanceWords(p.performance).flatMap(encodeU21),...(sharesJi?jiPairs(p.dynamicJi??defaultJi()):[])]:[])]);const started=Date.now();
      const poll=async()=>{await progress?.(state);this.onProgress?.({label:'Saving preset…',completed:state.progress,total:100});await new Promise(r=>setTimeout(r,25));state=await this.request<PresetCatalogState>(57);if(Date.now()-started>120000)throw Error('Preset operation timed out. Reconnect to inspect the device.');};
      while(state.phase===1&&!state.awaiting)await poll();
      if(state.phase===1&&state.awaiting){
        for(let at=0;at<frames.length;at+=64){const chunk=frames.slice(at,at+64);await this.request(72,[...encodeU21(at),chunk.length,...chunk.flatMap(v=>encodeU21(v+32768))]);if(at%1024===0)this.onProgress?.({label:'Saving sample…',completed:at,total:frames.length});}
        state=await this.request<PresetCatalogState>(57);
      }
      while(state.phase===1)await poll();
      await progress?.(state);if(state.phase!==2)throw Error(presetErrors[state.error??0]??'Preset operation failed. Check storage space or the SD card; complete saved data remains recoverable.');
      return state;
    }finally{this.onProgress?.();try{await this.request(71,[0]);}finally{if(resume)await this.start(before.instrument);}}
  }
  controls(){return this.request<ControllerState>(52); }
  monoSettings(config?:MonoConfig){return this.request<MonoConfig>(56,config?[config.flags,...encodeU21(config.glideMs),...(config.poly?[config.poly]:[])]:[]);}
  async controllerRoute(id:number,source:number,value:number){await this.request<number[]>(54,[id,source,...encodeU21(value+65536)]);return this.request(0);}
  private async readMatrix(){
    if(!this.advanced||this.matrixSupport===false)return;
    this.matrix=await this.request<number[]|undefined>(99);
  }
  async setMatrix(words?:number[]){
    const value=validateMatrix(words,fxSourceIds,fxTargetIds);
    if(!this.advanced||this.matrixSupport===false){
      if(value)throw Error("Update Advanced firmware to use SkyBow modifiers and curves.");
      return this.status();
    }
    const data=(value??Array(matrixWords).fill(0)).flatMap(encodeU21);
    for(let attempt=0;;attempt++){
      try{this.matrix=await this.request<number[]|undefined>(99,data);break;}
      catch(error){
        if(attempt>=12||!(error instanceof Error)||error.message!=="The board rejected this synth operation.")throw error;
        await new Promise(resolve=>setTimeout(resolve,30));
      }
    }
    return this.status();
  }
  async read() {
    let state=await this.request(0);if(this.advanced){this.controllerRoutes=await this.request<number[]>(55);this.mono=await this.monoSettings();}this.fx=await this.request<FxRack>(10);this.motion=await this.request<MotionState>(12);this.modulation=await this.request<ModulationSources>(16);
    await this.readMatrix();
    const meta=await this.request<SampleMeta>(20);
    if(!meta.busy&&(meta.crc!==this.sampleCrc||meta.length!==this.sample.frames.length)){
      if(state.state!=="stopped"){await this.stopAndWait();state=await this.request(0);}
      const frames:number[]=[];
      this.onProgress?.({label:"Reading sample…",completed:0,total:meta.length});
      try{for(let offset=0;offset<meta.length;offset+=64){frames.push(...await this.request<number[]>(26,[...encodeU21(offset),Math.min(64,meta.length-offset)]));if(offset%512===0||frames.length===meta.length)this.onProgress?.({label:"Reading sample…",completed:frames.length,total:meta.length});}}finally{this.onProgress?.();}
      if(sampleChecksum(frames)!==meta.crc&&meta.length)throw Error("Sample readback checksum mismatch.");
      this.sample={...defaultSample(),name:meta.length?"Imported sample":"",frames};this.sampleCrc=meta.crc;
    }
    this.sample={...this.sample,enabled:meta.enabled&&this.sample.frames.length>0,gain:meta.gain,direct:meta.direct,loop:meta.loop};
    const preset={...state.preset,matrix:this.matrix,mono:this.mono,controllerRoutes:this.controllerRoutes,sample:this.sample,modulation:this.modulation,effects:this.fx,tiltRoutes:this.motion.tiltRoutes};return {...state,state:state.state!=="stopped"&&meta.busy&&meta.enabled?"loading":state.state,preset};
  }
  async setSample(value:SampleExciter,force=false){
    const sample=validateSample(value),crc=sampleChecksum(sample.frames);
    this.onProgress?.({label:"Updating sample mode…"});
    try{
    const policyChanged=sample.enabled!==this.sample.enabled||JSON.stringify(sample.loop)!==JSON.stringify(this.sample.loop??defaultSampleLoop());
    let resume=false;if(policyChanged){const state=await this.request(0);resume=state.state!=="stopped";if(resume){await this.stop();for(let i=0;i<80;i++){if((await this.request(0)).state==="stopped")break;await new Promise(r=>setTimeout(r,30));}}}
    if(force||crc!==this.sampleCrc||sample.frames.length!==this.sample.frames.length){
      const state=await this.request(0),wasPlaying=state.state!=="stopped";
      if(wasPlaying){await this.stop();for(let i=0;i<80;i++){if((await this.request(0)).state==="stopped")break;await new Promise(r=>setTimeout(r,30));}}
      await this.request<SampleMeta>(21,[...encodeU21(sample.frames.length),...u32(crc),+(this.assetMedium==="flash")]);
      this.onProgress?.({label:"Sending sample…",completed:0,total:sample.frames.length});
      const bytes=new Uint8Array(sample.frames.length*2),view=new DataView(bytes.buffer);sample.frames.forEach((v,i)=>view.setInt16(i*2,v,true));
      await this.transferBlocks(22,bytes,(completed,total)=>this.onProgress?.({label:"Sending sample…",completed:completed/2,total:total/2}));
      this.onProgress?.({label:"Applying sample…"});
      await this.request<SampleMeta>(23);this.sampleCrc=crc;this.sample=sample;
      if(sample.loop?.mode)await this.configureSampleLoop(sample.loop);
      await this.request<SampleMeta>(24,[+sample.enabled,...encodeU21(sample.gain),...encodeU21(sample.direct)]);
      if(wasPlaying){await this.start();await this.waitSample();}
    }else{if(policyChanged)await this.configureSampleLoop(sample.loop!);await this.request<SampleMeta>(24,[+sample.enabled,...encodeU21(sample.gain),...encodeU21(sample.direct)]);this.sample=sample;}
    if(resume){await this.start();await this.waitSample();}
    return await this.request(0);
    }catch(error){try{await this.request(81);}catch{}throw error;}finally{this.onProgress?.();}
  }
  private async configureSampleLoop(loop:SampleLoop){return this.request<SampleMeta>(27,[loop.mode,...encodeU21(loop.start),...encodeU21(loop.end),...encodeU21(loop.crossfade)]);}
  private async waitSample(){this.onProgress?.({label:"Preparing synth…"});for(let i=0;i<300;i++){if(!(await this.request<SampleMeta>(20)).busy)return;await new Promise(r=>setTimeout(r,20));}throw Error("Sample transfer did not finish.");}
  async previewSample(){if(!this.sample.frames.length)throw Error("Import a sample first.");this.onProgress?.({label:"Preparing preview…"});try{await this.request<SampleMeta>(24,[1,...encodeU21(this.sample.gain),...encodeU21(this.sample.direct)]);this.sample.enabled=true;const state=await this.request(0);if(state.state==="stopped")await this.start();await this.waitSample();if(this.previewNeedsStartup){this.onProgress?.({label:"Preparing audio…"});await new Promise(resolve=>setTimeout(resolve,2000));this.previewNeedsStartup=false;}await this.request<SampleMeta>(25);return await this.request(0);}finally{this.onProgress?.();}}
  async readEffects(){return validateFx(await this.request<FxRack>(10));}
  async effects(fx:FxRack) { const f=validateFx(fx);
    const write=()=>{
      if(!this.supportsDelay)return this.request<FxRack>(11,encodeLegacyFx(f));
      // Earlier firmware takes the same layout under its own number. 1.0.8 refuses a Ping-pong other than off or
      // full from the left; 1.0.9 and 1.0.10 take full from either side.
      const sides=this.supportsDelaySides,part=this.supportsPingPongAmount;let values=f.values;
      if(sides?!part&&delayUsesPart(f):delayUsesSides(f)){
        if(f.order.includes(fxDelay))throw Error(sides?"Update Advanced firmware to set the Delay's Ping-pong part of the way.":"Update Advanced firmware for the Delay's Ping-pong amount, Offset and Skew.");
        values=f.values.map((row,i)=>i===fxDelayRow2?row.map((v,j)=>j===delayPingPong?delayPingPongWhole(v,sides):v):row);
      }
      return this.request<FxRack>(11,[...f.order,...Array(fxSlotCount-f.order.length).fill(0),...packWords16([...values.flat(),...f.steps]),...f.routes!.flatMap(v=>encodeU21(v+65536)),part?roomFxSchema:sides?sidesFxSchema:delayFxSchema]);
    };
    try{await write();}
    catch(error){
      // A board whose rack format is not known yet may be on older firmware, which refuses today's write: ask, and write its own.
      if(this.fxSchema!==undefined)throw error;
      await this.readEffects();
      if(this.supportsPingPongAmount)throw error;
      await write();
    }
    return this.request(0); }
  async expression() {const e=await this.request<PhysicalExpression>(8);this.motion=await this.request<MotionState>(12);return {...e,tiltX:this.motion.tiltX,tiltY:this.motion.tiltY,rock:this.motion.rock,motionValid:this.motion.valid,motionDetected:this.motion.detected};}
  async zeroMotion(){this.motion=await this.request<MotionState>(15);return this.motion;}
  async tiltRoute(id:number,axis:number,depth:number){this.motion=await this.request<MotionState>(14,[id,axis,...encodeU21(depth+65536)]);return this.request(0);}
  async modSetting(id:number,value:number){this.modulation=await this.request<ModulationSources>(18,[...encodeU14(id),...encodeU21(value)]);return this.request(0);}
  async modRoute(id:number,source:number,depth:number){this.modulation=await this.request<ModulationSources>(19,[id,source,...encodeU21(depth+65536)]);return this.request(0);}
  async setModulation(value:ModulationSources){const m=validateModulation(value);const settings=await this.supportedSettings(m);
    // A single 1085-byte write can lose packets on USB MIDI. The 180-word
    // transaction resets all appended rows. Send only differences from its
    // acknowledged state, one at a time, including packed range words.
    const count=Math.min(settings.length,detailSettingCount);
    this.modulation=await this.request<ModulationSources>(17,[...settings.slice(0,count).flatMap(encodeU21),...m.routes.flatMap(v=>encodeU21(v+65536))]);
    for(let id=count;id<settings.length;id++){
      if(this.modulation.settings[id]===settings[id])continue;
      this.modulation=await this.request<ModulationSources>(18,[...encodeU14(id),...encodeU21(settings[id])]);
      if(this.modulation.settings[id]!==settings[id])throw Error("SkyBow modulation readback mismatch.");
    }
    return this.request(0);
  }
  status(){return this.request(0);}
  samplerLoading(includeSource=false){return this.request<SamplerLoadingState>(63,includeSource?[1]:[]);}
  private samplerSessionSupported?: boolean;
  async liveSamplerLoading() {
    if (this.samplerSessionSupported !== false) {
      try {
        const state = await this.request<SamplerLoadingState>(63,[2]);
        this.samplerSessionSupported = state.session !== undefined;
        if (this.samplerSessionSupported) return state;
      } catch (error) {
        if (this.samplerSessionSupported || !(error instanceof Error) ||
            error.message !== "The board rejected this synth operation.") throw error;
        this.samplerSessionSupported = false;
      }
    }
    return this.samplerLoading(true);
  }
  async samplerSource(source:'patch'|'piano'){return this.samplerInstrument(source==='piano'?1:0);}
  async samplerInstrument(id:number){if(!Number.isInteger(id)||id<0||id>=16384||id%8192>1025||id===8193)throw Error('Invalid sampler instrument.');await this.stopAndWait();return this.request(51,encodeU14(id));}
  async samplerLibrary(refresh=false,folder=0):Promise<SamplerInstrument[]>{if(!Number.isInteger(folder)||folder<0||folder>32)throw Error("Invalid sampler folder.");const entries:SamplerInstrument[]=[];for(let first=folder*32+(this.assetMedium==="flash"?8192:0);first<folder*32+32+(this.assetMedium==="flash"?8192:0);first+=4)entries.push(...await this.request<SamplerInstrument[]>(64,[...encodeU14(first),refresh?1:0]));return entries;}
  samplerParameter(id:number,value:number,session?:number){return this.request(46,[id,...encodeU21(value),...(session===undefined?[]:encodeU21(session))]);}
  async samplerSettings(header?:Uint8Array):Promise<Uint8Array>{
    if(header && header.length!==128)throw Error('Sampler settings require a complete header.');
    await this.stopAndWait();
    return header ? this.writeStoppedSamplerSettings(header) : this.request<Uint8Array>(69,[0]);
  }
  writeStoppedSamplerSettings(header:Uint8Array,source?:number):Promise<Uint8Array> {
    if(header.length!==128)throw Error('Sampler settings require a complete header.');
    return this.request<Uint8Array>(69,[1,...Array.from(header).flatMap(b=>[b>>7,b&127]),...(source===undefined?[]:encodeU14(source))]);
  }
  playingSamplerSettings(session?:number){return this.request<Uint8Array>(69,session===undefined?[0]:[0,...encodeU21(session)]);}
  async uploadSamplerNamed(bytes:Uint8Array,folder:string,filename:string,progress?:(received:number,total:number)=>void){
    const text=(s:string)=>{if(!s.length||s.length>64||/[^\x20-\x7e]|[\\/:*?"<>|]/.test(s)||s.startsWith('.')||/[. ]$/.test(s))throw Error('Use a plain folder and filename.');return Array.from(s,c=>c.charCodeAt(0));};
    const f=text(folder),n=text(filename);if(!/\.hbs$/i.test(filename)||bytes.length<512||bytes.length%512)throw Error('Invalid prepared sampler file.');
    await this.stopAndWait();const {crc32}=await import('./sampler/prepare.mjs');
    try{const initial=await this.request<number>(65,[this.assetMedium==="flash"?2:0,f.length,n.length,...f,...n,...u32(bytes.length),...u32(crc32(bytes))]);if(initial!==0)throw Error('Invalid sampler initial offset.');
    await this.transferBlocks(66,bytes,progress);
    const received=await this.request<number>(67);if(received!==bytes.length)throw Error('Sampler transfer commit mismatch.');
    }catch(error){try{await this.request(50);}catch{/* A fresh transaction retries the temporary file. */}throw error;}
  }
  /** Renames, removes: false where the board refuses, as for a name that is taken or gone, or while a key is held. */
  private async manageSampler(action:number,parts:string[]){
    const text=parts.map(part=>Array.from(part,c=>c.charCodeAt(0)));
    try{await this.request<number>(68,[action+(this.assetMedium==="flash"?4:0),...text.map(part=>part.length),...text.flat()]);return true;}
    catch(error){if(error instanceof Error&&error.message==="The board rejected this synth operation.")return false;throw error;}
  }
  renameSampler(folder:string,from:string,to:string){return this.manageSampler(0,[folder,from,folder,to]);}
  removeSampler(folder:string,file:string){return this.manageSampler(1,[folder,file,'','']);}
  /** Sending stops the synth: a send that fails or is cancelled gives the player back the sound they had. */
  async sending<T>(send:()=>Promise<T>):Promise<T>{
    this.transferCancelled=false;
    const before=await this.status();
    try{return await send();}
    catch(error){if(before.state!=='stopped')await this.start(before.instrument).catch(()=>undefined);throw error;}
    finally{this.transferCancelled=false;}
  }
  /** Why EmberTape did not start, asked of the stopped board. Throws if the board does not answer. */
  async samplerProblem():Promise<'sound'|'choose'|'card'|'start'>{
    const refused=(error:unknown)=>{if(!(error instanceof Error)||error.message!=="The board rejected this synth operation.")throw error;};
    await this.stopAndWait();
    // The chosen sound's own header, then the card's first folders: both are only read.
    try{await this.request<Uint8Array>(69,[0]);return 'start';}catch(error){refused(error);}
    try{return (await this.request<SamplerInstrument[]>(64,[...encodeU14(1024),1])).length?'choose':'sound';}catch(error){refused(error);}
    return 'card';
  }
  private currentTuning?:TuningGrid;
  async readTuning():Promise<TuningGrid>{
    type Page={revision:number;count:number;root:number;period:number;offset:number;pitches:number[]};
    for(let attempt=0;attempt<3;++attempt){
      const first=await this.request<Page>(86,[...encodeU14(0),32]);
      if(this.currentTuning?.revision===first.revision)return this.currentTuning;
      const pitches=[...first.pitches];let consistent=true;
      while(pitches.length<first.count){const page=await this.request<Page>(86,[...encodeU14(pitches.length),32]);if(page.revision!==first.revision||page.count!==first.count||page.root!==first.root||page.period!==first.period){consistent=false;break;}pitches.push(...page.pitches);}
      if(!consistent)continue;
      if(pitches[0]!==0||pitches.some((p,i)=>p<0||p>=first.period||(i>0&&p<=pitches[i-1])))throw Error('Invalid board tuning grid.');
      return this.currentTuning={revision:first.revision,count:first.count,root:first.root,period:first.period,pitches};
    }
    throw Error('The tuning changed while reading it. Retry after the tuning settles.');
  }
  /** Main's held wavetable patch (kept in RAM across engine switches). */
  async readWavetable(){
    const words:number[]=[];let state=0,busy=false;
    let total=wavetableWordCount;
    for(let offset=0;offset<total;offset+=64){
      const reply=await this.request<{engine:number;state:number;busy:boolean;words:number[];total?:number}>(33,[...encodeU21(offset),Math.min(64,total-offset),wavetableEngine]);
      if(reply.engine!==wavetableEngine)throw Error('Update Advanced firmware for the wavetable editor.');
      if(offset===0)total=reply.total??wavetableWordCount;
      else if(reply.total!==undefined&&reply.total!==total)throw Error('LunaWave routes changed during readback. Retry loading the sound.');
      state=reply.state;busy=reply.busy;words.push(...reply.words);
    }
    return {patch:wavetableFromWords(words),state,busy};
  }
  /** The attack's audio: carried by the sound, or looked up in the asset library. */
  private async attackAudio(value?:WavetableAttack):Promise<AttackSample|undefined>{
    if(!value||hasAttackAudio(value))return value;
    const asset=value.id?await getAsset(value.id):undefined;
    if(asset?.kind!=='attack')throw Error(`This sound's attack “${value.name}” is not in this browser. Import the pack or sound that carries it.`);
    return attackSample(asset);
  }
  async setWavetableAttack(value?:WavetableAttack){
    const sample=validateAttack(await this.attackAudio(value));if(!sample)return;
    const crc=sampleChecksum(sample.frames);
    await this.stopAndWait();
    try{
      if(await this.request<number>(87,[...encodeU14(sample.frames.length),...u32(crc),+(this.assetMedium==='flash')])===1)return;
      const bytes=new Uint8Array(sample.frames.length*2),view=new DataView(bytes.buffer);sample.frames.forEach((v,i)=>view.setInt16(i*2,v,true));
      await this.transferBlocks(88,bytes,(completed,total)=>this.onProgress?.({label:'Sending attack sample…',completed,total}));
      await this.request(89);
    }catch(error){try{await this.request(91);}catch{}throw error;}finally{this.onProgress?.();}
  }
  async readWavetableAttack(patch:WavetablePatch):Promise<AttackSample|undefined>{
    const descriptor=patch.parameters[WavetableParameter.AttackFrames],length=attackWordCount(descriptor);if(!length)return undefined;
    const frames:number[]=[];for(let at=0;at<length;at+=64)frames.push(...await this.request<number[]>(90,[...encodeU14(at),Math.min(64,length-at)]));
    if(sampleChecksum(frames)!==attackCrc(patch))throw Error('Attack sample checksum mismatch.');
    const sample=validateAttack({name:'Custom attack',frames,encoding:attackEncoding(descriptor) as AttackEncoding})!,id=attackId(sample);
    // A recording this browser (or Sync) already knows keeps its name.
    const known=await getAsset(id).catch(()=>undefined);
    return {...sample,id,name:known?.name??sample.name};
  }
  async previewWavetableAttack(){await this.request(92);return this.status();}
  /** Staged whole-patch load; the board keeps its previous patch if any word is refused. */
  async applyWavetable(patch:WavetablePatch){
    if(!validWavetable(patch))throw Error('Invalid wavetable patch.');const words=wavetableWords(patch);
    await this.retryAdvanced(30,words.length===wavetableWordCount?[wavetableEngine]:[wavetableEngine,...encodeU21(words.length)]);
    for(let at=0;at<words.length;at+=64)await this.request(31,[...encodeU21(at),Math.min(64,words.length-at),...words.slice(at,at+64).flatMap(encodeU21)]);
    await this.request(32);
  }
  async selectWavetableTable(crc:number,bytes?:Uint8Array,progress?:(done:number,total:number)=>void){
    await this.stopAndWait();
    const select=async()=>{const selected=await this.request<number>(77,u32(crc));if(selected!==crc)throw Error('The board selected a different table.');};
    // Select quiesces audio even if an abandoned candidate prevents selection.
    // Abort only afterward: main's stopped state can retain an idle renderer.
    try{await select();return;}catch{}
    await this.request(76);
    try{await select();return;}catch{}
    if(!bytes)throw Error('This table is not in the browser library. Import its WAV or a sound containing it.');
    await this.transferWavetableTable(crc,bytes,false,progress);
  }
  // The board's shared asset library (docs/asset-library-plan.md in Advanced).
  private assetIndex(request:number,medium:'sd'|'flash',kind:number,start=0,bytes:Uint8Array=new Uint8Array()){
    return this.request<{arg0:number;arg1:number;bytes:Uint8Array}>(94,[request,+(medium==='flash'),kind,...encodeU21(start),...Array.from(bytes).flatMap(b=>[b>>7,b&127])]);
  }
  /** Runs maintenance that sends assets while the board holds its live sound,
   * and restores that sound (and playback) afterwards. */
  async holdingLiveSound<T>(work:()=>Promise<T>):Promise<T>{
    const before=await this.status(),resume=before.state!=='stopped';
    if(resume)await this.stopAndWait();
    await this.request(71,[1]);
    try{return await work();}
    finally{this.onProgress?.();try{await this.request(71,[0]);}finally{if(resume)await this.start(before.instrument);}}
  }
  /** Records that the board has every factory sound there is, so Sync stops offering the newest. */
  async factorySoundsGiven(){await new PresetSyncClient(this.transport).factorySoundSet(factorySoundSets.length);window.dispatchEvent(new Event(factorySoundsGiven));}
  /** The names the held Wavetable sound knows its table and attack by (each with the CRC32 it names). */
  boardAssetNames(){return this.request<BoardAssetNames>(95);}
  /** Tells the board what the held sound's table and attack are called, so its saved file can name a missing one. */
  nameBoardAssets(names:BoardAssetNames){
    const name=(text:string)=>{const out=new Uint8Array(40);let b=new TextEncoder().encode(text);while(b.length>39){text=text.slice(0,-1);b=new TextEncoder().encode(text);}out.set(b);return Array.from(out);};
    return this.request<BoardAssetNames>(95,[...u32(names.tableCrc>>>0),...u32(names.attackCrc>>>0),...[...name(names.table),...name(names.attack)].flatMap(b=>[b>>7,b&127])]);
  }
  private nameWavetableAssets(p:WavetablePreset){return this.nameBoardAssets({tableCrc:tableCrc(p),attackCrc:attackCrc(p),table:tableCrc(p)?p.table?.name??'':'',attack:p.attack&&attackCrc(p)?p.attack.name:''});}
  /** A stored Wavetable sound's table and attack words and saved names, read without loading it (stops the synth). */
  async storedBoardAssets(slot:number,medium:1|2){await this.stopAndWait();return this.request<{tableCrc:number;attackFrames:number;attackCrc:number;names:BoardAssetNames}>(96,[...encodeU14(slot),medium]);}
  /** Every asset the board's index lists on one medium, tables then attacks. */
  async boardAssets(medium:'sd'|'flash'):Promise<BoardAsset[]>{
    await this.stopAndWait();const rows:BoardAsset[]=[];
    for(const kind of [1,2]){
      for(let at=0;;){
        const r=await this.assetIndex(0,medium,kind,at),counts=[r.bytes[0]|r.bytes[1]<<8,r.bytes[2]|r.bytes[3]<<8],n=r.bytes[4];
        for(let i=0;i<n;++i)rows.push(decodeRecord(r.bytes.subarray(8+i*recordBytes,8+(i+1)*recordBytes)));
        at+=n;if(!n||at>=counts[kind-1])break;
      }
    }
    return rows;
  }
  /** Adds an asset already stored on the medium to its index; the board checks its identity against its bytes. */
  async registerBoardAsset(medium:'sd'|'flash',asset:Pick<Asset,'kind'|'id'|'name'|'collection'|'crc'|'descriptor'>,factory=false){
    await this.stopAndWait();const r=await this.assetIndex(1,medium,0,0,encodeRecord(asset,factory));
    if(r.arg0===BoardChange.Conflict)throw Error(`The HexBoard already holds a different asset stored under the same name as “${asset.name}”.`);
    if(r.arg0===BoardChange.Full)throw Error('The HexBoard asset library is full. Erase an asset you no longer use.');
    if(r.arg0!==BoardChange.Done)throw Error(`The HexBoard could not add “${asset.name}” to its asset library.`);
  }
  async renameBoardAsset(medium:'sd'|'flash',id:string,name:string){
    await this.stopAndWait();const bytes=new Uint8Array(16+nameBytes);bytes.set(idBytes(id));bytes.set(encodeRecord({kind:'table',id,name,crc:1,descriptor:0}).subarray(24,24+nameBytes),16);
    if((await this.assetIndex(3,medium,0,0,bytes)).arg0!==BoardChange.Done)throw Error('The HexBoard could not rename that asset.');
  }
  /** Removes the asset from the board: its index record, then its file. Sounds that use it load with a notice. */
  async eraseBoardAsset(medium:'sd'|'flash',id:string){
    await this.stopAndWait();if((await this.assetIndex(2,medium,0,0,idBytes(id))).arg0!==BoardChange.Done)throw Error('The HexBoard could not erase that asset.');
  }
  /** The asset files stored on a medium, indexed or not: CRC32 and length in words (0 for a table). */
  async boardAssetFiles(medium:'sd'|'flash',kind:'table'|'attack'){
    await this.stopAndWait();const files:{crc:number;words:number}[]=[];
    for(let at=0;;){
      const r=await this.assetIndex(4,medium,kindCode[kind],at),v=new DataView(r.bytes.buffer,r.bytes.byteOffset,r.bytes.byteLength);
      for(let i=0;i<r.arg0;++i)files.push({crc:v.getUint32(6*i,true),words:v.getUint16(6*i+4,true)});
      at+=r.arg0;if(!r.arg1)break;
    }
    return files;
  }
  /** Puts the asset in the board's library: registers a copy already stored
   * there, or sends it to `preferred` (the other medium if that fails) first.
   * Returns where it is. */
  /** Lists an asset the board already stores, wherever it is; undefined when it stores none. */
  async registerStoredAsset(asset:Pick<Asset,'kind'|'id'|'name'|'collection'|'crc'|'descriptor'>,factory=false,preferred:'sd'|'flash'='flash'):Promise<'sd'|'flash'|undefined>{
    for(const medium of [preferred,preferred==='flash'?'sd':'flash'] as const){try{await this.registerBoardAsset(medium,asset,factory);return medium;}catch(error){if(error instanceof Error&&/already holds|full/.test(error.message))throw error;}}
    return undefined;
  }
  async installBoardAsset(asset:Asset,preferred:'sd'|'flash',factory=false,progress?:(done:number,total:number)=>void):Promise<'sd'|'flash'>{
    const media:('sd'|'flash')[]=[preferred,preferred==='flash'?'sd':'flash'];
    const stored=await this.registerStoredAsset(asset,factory,preferred);if(stored)return stored;
    let failure:unknown;const held=this.assetMedium;
    for(const medium of media){
      try{
        this.assetMedium=medium;
        // Reported to the caller and to the board's display.
        const report=(done:number,total:number)=>{progress?.(done,total);this.boardProgress({label:`Installing ${asset.name}`,completed:done,total});};
        if(asset.kind==='table')await this.transferWavetableTable(asset.crc,asset.data,true,report);else await this.setWavetableAttack(attackSample(asset));
        await this.registerBoardAsset(medium,asset,factory);return medium;
      }catch(error){failure=error;}finally{this.assetMedium=held;}
    }
    throw failure instanceof Error?failure:Error(`The HexBoard has no room for “${asset.name}”.`);
  }
  private async ensurePresetTable(crc:number,id?:string){
    try{if(await this.request<number>(78,u32(crc))===crc)return;}catch{/* A browser copy can supply a missing card asset. */}
    const asset=await presetTable(crc,id);
    if(!asset)throw Error('Copy the prepared table to the HexBoard SD card or import it into this browser.');
    await this.transferWavetableTable(crc,asset.prepared,true);
  }
  private async transferWavetableTable(crc:number,bytes:Uint8Array,durableOnly=false,progress?:(done:number,total:number)=>void){
    const {crc32,validateAsset}=await import('./wavetable/prepare.mjs');if(validateAsset(bytes)!==crc)throw Error('The table does not match this sound.');
    try {await this.request(73,[...u32(bytes.length),...u32(crc32(bytes)),+(this.assetMedium==="flash")]);await this.transferBlocks(74,bytes,progress);if(await this.request<number>(75,durableOnly?[1]:[])!==crc)throw Error('The board received a different table.');}catch(error){try{await this.request(76);}catch{}throw error;}
  }
  editWavetable(index:number,value:number){return this.retryAdvanced(34,[...encodeU21(index),...encodeU21(value),wavetableEngine]);}
  /** One route: a bypassed route keeps its depth (bit 12 of the key). */
  routeWavetable(index:number,source:number,destination:number,depth:number,bypassed=false,curve=0,range=0){return this.retryAdvanced(35,[...encodeU21(index),...encodeU21(routeKey(source,destination,bypassed,curve,range)),...encodeU21(depth+65536),wavetableEngine]);}
  private async retryAdvanced(operation:number,data:number[]){for(let attempt=0;;attempt++){try{return await this.request(operation,data);}catch(error){if(attempt>=30||!(error instanceof Error)||error.message!=="The board rejected this synth operation.")throw error;await new Promise(r=>setTimeout(r,30));}}}
  /** `label` replaces the progress text when the start has a more specific reason than preparing the engine. */
  async start(instrument = 2, samplerSource?:number, label?:string) {
    if(samplerSource!==undefined&&(instrument!==6||!Number.isInteger(samplerSource)||samplerSource<0||samplerSource>=16384||samplerSource%8192>1025||samplerSource===8193))throw Error('Invalid sampler instrument.');
    this.previewNeedsStartup=true;const startedAt=Date.now();this.onProgress?.({label:label??`Preparing ${engineNames[instrument]??'synth'}…`,startedAt,expectedMs:prepareEstimate(instrument)});
    try{let state=await this.request(1,samplerSource===undefined?[instrument]:[instrument,...encodeU14(samplerSource)]);while(state.state==='loading'){
      if(Date.now()-startedAt>(instrument===6?90000:45000))throw Error('The synth did not become playable. Retry the connection.');await new Promise(r=>setTimeout(r,50));
      try{state=await this.request(0);}catch(error){if(Date.now()-startedAt>(instrument===6?90000:45000))throw error;}
      // While a start is pending the board answers only with its state: a refused progress read then means "still starting".
      if(instrument===6&&state.instrument===6&&state.state==='loading'&&(await this.samplerLoading().catch(()=>undefined))?.phase===3)throw Error('The sampler could not verify the sound audio.');
    }
    if(state.state!=='playing'||state.instrument!==instrument)throw Error(`${engineNames[instrument]??'The synth'} didn’t start on the HexBoard. Try again, or choose another sound.`);
    if(samplerSource!==undefined&&(await this.samplerLoading(true)).source!==samplerSource)throw Error('The requested sampler sound could not start.');
    if(this.advanced||instrument>=4)this.previewNeedsStartup=false;return state;
    }finally{this.onProgress?.();}
  }
  stop(samplerSession?:number) { return this.request(2,samplerSession===undefined?[]:encodeU21(samplerSession)); }
  parameter(id: number, value: number) { return this.request(3, [id, ...encodeU21(value)]); }
  route(id: number, source: number, depth: number) { return this.request(4, [id, source, ...encodeU21(depth + 65536)]); }
  bend(semitones: number) { return this.request(5, encodeU21(Math.round(semitones * 65536) + 131072)); }
  retuneHz(key: number, tone: number, hz: number) { return this.request(6, [...encodeU14(key), tone, ...encodeLogPitchHz(hz)]); }
  performance(config?:PerformanceConfig){
    if(config)return this.request<PerformanceState>(42,performanceWords(config).flatMap(encodeU21));
    return this.whenFree<PerformanceState>(41);
  }
  /** The board refuses these while it starts or loads a sound: ask again for a few seconds. */
  private async whenFree<T>(operation:number,data:number[]=[],attempt=0):Promise<T>{
    try{return await this.request<T>(operation,data);}
    catch(error){if(attempt>=60||!(error instanceof Error)||error.message!==boardBusy)throw error;await new Promise(r=>setTimeout(r,50));return this.whenFree(operation,data,attempt+1);}
  }
  /** Dynamic JI: read it, or change one thing. Undefined on a HexBoard whose firmware does not share it. */
  async dynamicJi(edit?:JiEdit):Promise<JiState|undefined>{
    if(this.withoutJi)return undefined;
    if(edit){
      const data='switch' in edit?[0,+edit.switch]:'own' in edit?[1,+edit.own]:'sound' in edit?[2,...jiPairs(edit.sound)]:'mine' in edit?[3,...jiPairs(edit.mine)]:'ratios' in edit?[4,edit.ratios>>7,edit.ratios&127]:'undo' in edit?[5]:[6,...jiPairs(edit.arrive)];
      if(!this.sharesJi&&!await this.dynamicJi())return undefined;
      return this.whenFree<JiState>(98,data);
    }
    try{const state=await this.whenFree<JiState>(98);this.sharesJi=true;return state;}
    catch(error){if(error instanceof Error&&error.message===jiRefused){this.withoutJi=true;return undefined;}throw error;}
  }
  private withoutJi=false;private sharesJi=false;
  clearArpeggio(){return this.request<PerformanceState>(43);}
  savePerformance(){return this.request<PerformanceState>(44);}
  private presetVelocity(kind:PhysicalVelocityEngine){return this.request(45,[kind]);}
  velocityEngine(kind: PhysicalVelocityEngine) { return this.request(9, [kind]); }
  // Explicit editor loads persist once; benchmark callers keep RAM-only apply.
  async load(preset:PhysicalPreset,persist=true) {
    const before=await this.request(0),resume=before.state!=="stopped";
    await this.request(61);if(resume)await this.stopAndWait();
    try {
      await this.apply(storedPreset(preset) as PhysicalPreset);
      this.onProgress?.({label:"Saving startup patch…"});
      if(persist)await this.request(28);
    } finally {this.onProgress?.();try{if(resume)await this.start();}finally{await this.request(62);}}
    return this.read();
  }
  async stopAndWait(samplerSession?:number){await this.stop(samplerSession);for(let i=0;i<100;i++){if((await this.request(0)).state==="stopped")return;await new Promise(r=>setTimeout(r,30));}throw Error("Synth did not stop for patch storage.");}
  async apply(preset: PhysicalPreset,withSample=true) {
    const p = physicalPresetFromUnknown(preset);
    if(!physicalCost(p).fits)throw Error("DSP budget full. Reduce the effects, Drive, Pin or modulation before loading this patch.");
    await this.supportedSettings(p.modulation);
    if(!this.supportsVolumeRoutes&&([...p.routes.slice(21,24),...p.tiltRoutes.slice(14,16)].some(Boolean)||p.modulation.settings[pitchWords.spring+7]!==32768))throw Error("Update Advanced firmware to move Volume with Velocity, Pressure, Release, tilt or Mod Spring.");
    await this.readMatrix();
    if(p.matrix&&(!this.advanced||this.matrixSupport===false))throw Error("Update Advanced firmware to use SkyBow modifiers and curves.");
    if(this.advanced)await this.monoSettings(validateMono(p.mono));
    const retry=async(run:()=>Promise<unknown>)=>{for(let attempt=0;;++attempt){try{return await run();}catch(error){if(attempt>=24||!(error instanceof Error)||error.message!=="The board rejected this synth operation.")throw error;await new Promise(r=>setTimeout(r,30));}}};
    // Clear cost before allocating a replacement. This runs during an explicit
    // patch load, never on a normal note or expression update.
    if(this.matrix)await retry(()=>this.setMatrix());
    if(this.advanced)await retry(()=>this.request(53,Array(66).fill(65536).flatMap(encodeU21)));
    // A staged save never touches the device's sample: the live sound keeps it.
    if(withSample){await this.request<SampleMeta>(24,[0,...encodeU21(p.sample.gain),...encodeU21(p.sample.direct)]);this.sample={...this.sample,enabled:false};}
    const neutralFx={...p.effects,order:[],routes:Array(fxRouteCount).fill(0),values:p.effects.values.map((row,i)=>i===4?row.map((v,j)=>j===0?0:v):row)};
    await retry(()=>this.effects(neutralFx));
    await retry(()=>this.setModulation({...p.modulation,settings:p.modulation.settings.slice(0,detailSettingCount),routes:Array(66).fill(0)}));
    await retry(()=>this.request<MotionState>(13,Array(66).fill(65536).flatMap(encodeU21)));
    await retry(()=>this.request(7,[...p.parameters.flatMap(encodeU21),...Array(99).fill(65536).flatMap(encodeU21),p.velocityEngine]));
    await this.request(7, [...p.parameters.flatMap(encodeU21), ...p.routes.flatMap(v => encodeU21(v + 65536)), p.velocityEngine]);
    for(let attempt=0;;++attempt){try{this.motion=await this.request<MotionState>(13,p.tiltRoutes.flatMap(v=>encodeU21(v+65536)));break;}catch(error){if(attempt>=20 || !(error instanceof Error) || error.message!=="The board rejected this synth operation.")throw error;await new Promise(resolve=>setTimeout(resolve,30));}}
    for(let attempt=0;;++attempt){try{await this.setModulation(p.modulation);break;}catch(error){if(attempt>=20||!(error instanceof Error)||error.message!=="The board rejected this synth operation.")throw error;await new Promise(resolve=>setTimeout(resolve,30));}}
    // The model batch may still be draining through SPI. Retry rack backpressure.
    for(let attempt=0;;++attempt){try{await this.effects(p.effects);if(this.advanced)await retry(()=>this.request(53,(p.controllerRoutes??Array(66).fill(0)).flatMap(v=>encodeU21(v+65536))));if(p.matrix)await this.setMatrix(p.matrix);const result=withSample?await this.setSample(p.sample,!p.sample.frames.length):await this.request(0);return result;}catch(error){if(attempt>=12 || !(error instanceof Error) || error.message!=="The board rejected this synth operation.")throw error;await new Promise(resolve=>setTimeout(resolve,30));}}
  }
  private transferBlocks(operation:number,bytes:Uint8Array,progress?:(done:number,total:number)=>void){
    const task=this.tail.catch(()=>undefined).then(async()=>{
      if(this.transferCancelled)throw new TransferCancelledError();
      if(this.serialUpload)try{return await this.serialUpload.transfer((operation===22||operation===88)?2:operation===74?1:0,bytes,progress);}catch(error){throw this.transferCancelled?new TransferCancelledError():error;}
      // Operation 22 answers with the synth's state, not an offset: its commit checks the whole transfer.
      const unnumbered=operation===22;
      for(let offset=0;offset<bytes.length;offset+=1024){
        if(this.transferCancelled)throw new TransferCancelledError();
        const batch=[];
        for(let index=0;index<4&&offset+index*256<bytes.length;++index){
          const at=offset+index*256,chunk=bytes.subarray(at,at+256),packed:number[]=[];
          for(let i=0;i<chunk.length;i+=7){const group=chunk.subarray(i,i+7);packed.push(group.reduce((mask,b,j)=>mask|((b>>7)<<j),0),...Array.from(group,b=>b&127));}
          batch.push(this.rpc<number>(operation,[16,...u32(at),...encodeU14(chunk.length),...packed]).then(end=>{if(!unnumbered&&end!==at+chunk.length)throw Error("Audio transfer offset mismatch.");}));
        }
        const results=await Promise.allSettled(batch);const failed=results.find(r=>r.status==="rejected");if(failed?.status==="rejected")throw failed.reason;
        progress?.(Math.min(bytes.length,offset+1024),bytes.length);
      }
    });
    this.tail=task;return task;
  }
  protected request<T = PhysicalState>(operation: number, data: number[] = []): Promise<T> {
    const run = this.tail.catch(() => undefined).then(() => this.rpc<T>(operation, data));
    this.tail = run; return run;
  }
  private rpc<T>(operation: number, data: number[]): Promise<T> {
    if (this.closed) return Promise.reject(new SynthRequestCancelledError());
    const transaction = nextTransaction++ % 16383 + 1;
    return new Promise((resolve, reject) => {
      let unsubscribe = () => {}; let done = false;
      const finish = (error?: Error, state?: T) => {
        if (done) return;
        done = true; clearTimeout(timer); unsubscribe(); this.aborts.delete(cancel);
        if (error) reject(error); else resolve(state!);
      };
      const timer = setTimeout(() => finish(Error("The board did not reply. Reconnect to retry.")), operation===49||operation===67?90000:5000);
      const cancel = () => finish(new SynthRequestCancelledError());this.aborts.add(cancel);
      unsubscribe = this.transport.subscribe(bytes => {
        if (bytes[0] !== 0xf0 || bytes[1] !== 0x7d || bytes[2] !== 0x10) return;
        try {
          const frame = decodePresetSyncFrame(bytes);
          if (frame.transactionId !== transaction) return;
          if (frame.message === 7) {
            if(operation===99&&[3,13].includes(frame.payload[1])&&!data.length){this.matrixSupport=false;finish();return;}
            finish(Error((operation===98||operation===41)&&frame.payload[1]===8?boardBusy:operation===98?jiRefused:operation===41?"Update Advanced main firmware to use the global arpeggiator.":frame.payload[1] === 3 ? operation>=16?"Update Advanced firmware for envelope and LFO modulation.":"Update Advanced main firmware for preset velocity engines." : frame.payload[1] === 9 ? "DSP budget full. Reduce another effect, feature or modulation first." : frame.payload[1] === 8 ? "Stop Learn or Calibration and release keys before changing the velocity engine or loading a sound." : operation===21?"Release the keys and stop the synth before importing a sample.":operation===25?"Release the keys before sample preview.":operation===42?"Release the keys before switching Arp on/off or changing its output. If playback is being tested, wait for it to finish.":operation===44?"The board is loading a sound. Save performance settings again in a moment.":"The board rejected this synth operation."));
          } else if(operation===93&&frame.message===0x5a){
            const p=frame.payload;if(p.length!==159||p[0]!==17||![0,2,3,4,5,6,7].includes(p[6]))throw Error('Invalid HexBoard sound notification.');
            const revision=p.slice(1,6).reduce((a,b)=>a*128+b,0);
            const name=Uint8Array.from({length:76},(_,i)=>{if(p[7+i*2]>1)throw Error('Invalid sound name.');return p[7+i*2]*128+p[8+i*2];});
            const end=name.indexOf(0);if(end<0)throw Error('Invalid sound name.');
            finish(undefined,{revision,engine:p[6],name:new TextDecoder().decode(name.slice(0,end))} as T);return;
          } else if(operation>=87&&operation<=92&&frame.message===0x56){
            const p=frame.payload;if(p.length!==7||p[0]!==17||p[1]!==7)throw Error('Invalid attack response.');finish(undefined,p.slice(2).reduce((a,b)=>a*128+b,0) as T);return;
          } else if(operation===90&&frame.message===0x57){
            const p=frame.payload;if(p[0]!==17||p[1]!==data[2]||p.length!==2+3*p[1])throw Error('Invalid attack sample data.');const values=Array.from({length:p[1]},(_,i)=>decodeU21(p.slice(2+3*i,5+3*i))-32768);if(values.some(v=>v<-32768||v>32767))throw Error('Invalid attack PCM.');finish(undefined,values as T);return;
          } else if(operation===86&&frame.message===0x55){
            const p=frame.payload,u32=(at:number)=>p.slice(at,at+5).reduce((a,b)=>a*128+b,0),float=(at:number)=>{const n=u32(at);if(n>0xffffffff)throw Error('Invalid tuning word.');const b=new ArrayBuffer(4),v=new DataView(b);v.setUint32(0,n,true);return v.getFloat32(0,true);};
            if(p.length<22||p[0]!==17||p[1]!==6||p[21]<1||p[21]>32||p.length!==22+5*p[21])throw Error('Update Advanced firmware for tuning-aware synthesis.');
            const count=decodeU14(p.slice(7,9)),offset=decodeU14(p.slice(19,21)),root=float(9),period=float(14),revision=u32(2),pitches=Array.from({length:p[21]},(_,i)=>float(22+5*i));
            if(!revision||count<1||count>1024||offset!==decodeU14(data.slice(0,2))||offset+pitches.length>count||pitches.length!==Math.min(data[2],count-offset)||!Number.isFinite(root)||Math.abs(root)>256||!Number.isFinite(period)||period<=0||pitches.some(v=>!Number.isFinite(v)))throw Error('Invalid board tuning grid.');
            finish(undefined,{revision,count,offset,root,period,pitches} as T);return;
          } else if(operation===97&&frame.message===0x5e){finish();return;
          } else if(operation===94&&frame.message===0x5b){
            const p=frame.payload,length=p.length>=10?decodeU14(p.slice(8,10)):-1;
            if(p[0]!==17||p[1]!==data[0]||length<0||length>256||p.length!==10+2*length)throw Error('Update Advanced firmware for the shared asset library.');
            const bytes=Uint8Array.from({length},(_,i)=>{if(p[10+2*i]>1)throw Error('Invalid asset data from the HexBoard.');return p[10+2*i]*128+p[11+2*i];});
            finish(undefined,{arg0:decodeU21(p.slice(2,5)),arg1:decodeU21(p.slice(5,8)),bytes} as T);return;
          } else if((operation===95&&frame.message===0x5c)||(operation===96&&frame.message===0x5d)){
            // Asset names: CRC32s, then two 40-byte names as 7-bit pairs.
            const p=frame.payload,stored=operation===96,head=stored?24:11;
            if(p[0]!==17||p.length!==head+160)throw Error('Update Advanced firmware for asset names.');
            const u32=(at:number)=>p.slice(at,at+5).reduce((a,b)=>a*128+b,0);
            const bytes=Uint8Array.from({length:80},(_,i)=>{if(p[head+2*i]>1)throw Error('Invalid asset name from the HexBoard.');return p[head+2*i]*128+p[head+1+2*i];});
            const text=(b:Uint8Array)=>{const end=b.indexOf(0);return new TextDecoder().decode(b.subarray(0,end<0?b.length:end));};
            const names={tableCrc:u32(stored?14:1),attackCrc:u32(stored?19:6),table:text(bytes.subarray(0,40)),attack:text(bytes.subarray(40))};
            finish(undefined,(stored?{tableCrc:u32(1),attackFrames:decodeU21(p.slice(6,9)),attackCrc:u32(9),names}:names) as T);return;
          } else if(operation===80&&frame.message===0x4f){
            const p=frame.payload;if(frame.message!==0x4f||p.length!==11||p[0]!==17)throw Error("Invalid storage status.");const value=(at:number)=>p.slice(at,at+5).reduce((a,b)=>a*128+b,0);finish(undefined,{freeBytes:value(1),totalBytes:value(6)} as T);return;
          } else if((operation===57||operation===58)&&frame.message===0x43){
            const p=frame.payload,capacity=decodeU14(p.slice(21,23)),slot=decodeU14(p.slice(4,6));if(p.length<27||p.length>30||p[0]!==17||p[1]!==2||p[2]>3||p[3]>9||![3072,4096].includes(capacity)||slot>=capacity||p[6]>2||p[7]>100||p[19]!==[2,4,5,7][Math.floor(slot/1024)]||p[20]>=32||p[23]!==32)throw Error('Update Advanced firmware for the folder preset library.');const mask=p.slice(8,13).reduce((a,b)=>a*128+b,0);if(mask>0xffffffff)throw Error('Invalid preset folder mask.');finish(undefined,{phase:p[2],action:p[3],slot:decodeU14(p.slice(4,6)),medium:p[6],progress:p[7],mask,elapsedMs:decodeU21(p.slice(13,16)),maxSliceUs:decodeU21(p.slice(16,19)),engine:p[19],folder:p[20],capacity,folderCapacity:32,heapMin:decodeU21(p.slice(24,27)),error:p.length>27?p[27]:0,awaiting:p[28]===1,missing:p.length>29?p[29]&3:0} as T);
          } else if(operation===59&&frame.message===0x44){
            const p=frame.payload;if(p.length!==259||p[0]!==17||p[1]!==data[0]||p[2]!==data[1])throw Error('Invalid preset label.');const bytes=Uint8Array.from({length:128},(_,i)=>{if(p[3+i*2]>1)throw Error('Invalid preset label byte.');return (p[3+i*2]<<7)|p[4+i*2];});const text=(offset:number,n:number)=>{const b=bytes.slice(offset,offset+n),end=b.indexOf(0);return new TextDecoder('utf-8',{fatal:true}).decode(b.slice(0,end<0?n:end));};if(![2,3,4,5,7].includes(bytes[8])||bytes[9]>1)throw Error('Invalid preset engine.');finish(undefined,{engine:bytes[8],favorite:!!bytes[9],name:text(12,76),folder:text(88,40)} as T);
          } else if(operation>=73&&operation<=78&&frame.message===0x4d){
            const p=frame.payload;if(p.length!==6||p[0]!==17||p[1]>15)throw Error('Invalid table transfer acknowledgement.');finish(undefined,p.slice(1).reduce((n,b)=>n*128+b,0) as T);
          } else if(operation===71&&frame.message===0x4c){
            const p=frame.payload;if(p.length!==2||p[0]!==17||p[1]>1)throw Error('Update Advanced firmware to save without loading.');finish(undefined,{staged:p[1]===1} as T);
          } else if(operation===70&&frame.message===0x4b){
            const p=frame.payload,n=(p.length-3)/156;if(p[0]!==17||p[1]>deviceFavoriteLimit||p[2]!==data[0]||!Number.isInteger(n)||n!==data[1])throw Error('Update Advanced firmware for shared favorites.');
            const rows=Array.from({length:Math.max(0,Math.min(n,p[1]-p[2]))},(_,i)=>{const at=3+i*156,b=Uint8Array.from({length:76},(_,c)=>{if(p[at+4+c*2]>1)throw Error('Invalid favorite name.');return (p[at+4+c*2]<<7)|p[at+5+c*2];}),end=b.indexOf(0);if(p[at+2]<1||p[at+2]>2)throw Error('Invalid favorite storage.');return {slot:decodeU14(p.slice(at,at+2)),medium:p[at+2] as 1|2,engine:p[at+3],name:new TextDecoder('utf-8',{fatal:true}).decode(b.slice(0,end<0?76:end))};});
            finish(undefined,{count:p[1],rows} as T);
          } else if(operation===60&&frame.message===0x46){
            const p=frame.payload;if(p[0]!==17||p[1]!==data[0]||p[2]!==data[1]||p.length!==3+p[2]*96)throw Error('Invalid preset folders.');const folders=Array.from({length:p[2]},(_,row)=>{const b=Uint8Array.from({length:48},(_,i)=>{const at=3+row*96+i*2;if(p[at]>1)throw Error('Invalid folder byte.');return p[at]*128+p[at+1];}),mask=new DataView(b.buffer).getUint32(0,true),name=b.slice(4,44),end=name.indexOf(0);if(end<0)throw Error('Invalid folder name.');return {index:p[1]+row,mask,name:new TextDecoder('utf-8',{fatal:true}).decode(name.slice(0,end))};});finish(undefined,folders as T);
          } else if((operation===61||operation===62)&&frame.message===0x45){if(frame.payload.length!==1||frame.payload[0]!==17)throw Error('Invalid preset transition response.');finish(undefined,undefined as T);
          } else if(operation===52&&frame.message===0x40){
            const p=frame.payload;if(p.length!==25||p[0]!==17||p[1]>1||p[2]>2||p[3]>1||p[16]>1||p[17]>1||p[18]>1)throw Error('Invalid controller state.');const numbers=Array.from({length:4},(_,i)=>decodeU21(p.slice(4+i*3,7+i*3)));if(numbers.some(v=>v>4095))throw Error('Invalid pedal ADC state.');const expression=decodeU21(p.slice(19,22)),modulation=decodeU21(p.slice(22,25));if(expression>65535||modulation>65534)throw Error('Invalid controller values.');finish(undefined,{play:!!p[1],pedal:p[2],invert:!!p[3],minimum:numbers[0],maximum:numbers[1],tip:numbers[2],ring:numbers[3],valid:!!p[16],sustain:!!p[17],armed:!!p[18],expression:expression/65535,modulation:(modulation-32767)/32767} as T);
          } else if(operation>=53&&operation<=55&&frame.message===0x41){
            const p=frame.payload;if(p.length!==199||p[0]!==17)throw Error('Invalid controller routes.');const values=Array.from({length:66},(_,i)=>decodeU21(p.slice(1+i*3,4+i*3))-65536);if(values.some((v,i)=>!validWord(v,fromPhysical(7+i%2))||[8,21,27,31].includes(Math.floor(i/2))&&v!==0))throw Error('Invalid controller routes.');this.controllerRoutes=values;finish(undefined,values as T);
          } else if(operation===69&&frame.message===0x4a){
            const p=frame.payload;if(p.length!==257||p[0]!==17)throw Error('Invalid sampler settings reply.');const bytes=Uint8Array.from({length:128},(_,i)=>{if(p[1+i*2]>1)throw Error('Invalid sampler settings byte.');return p[1+i*2]*128+p[2+i*2];});finish(undefined,bytes as T);
          } else if(operation>=65&&operation<=68&&frame.message===0x49){
            const p=frame.payload;if(p.length!==6||p[0]!==17||p[1]>15)throw Error('Invalid sampler transfer acknowledgement.');finish(undefined,p.slice(1).reduce((n,b)=>n*128+b,0) as T);
          } else if(operation===64&&frame.message===0x48){
            finish(undefined,decodeSamplerLibrary(frame.payload,decodeU14(data.slice(0,2))) as T);
          } else if(operation===63&&frame.message===0x47){
            finish(undefined,decodeSamplerLoading(frame.payload) as T);
          } else if(operation>=46&&operation<=51&&frame.message===0x35){
            finish(undefined,decodePhysicalState(frame.payload) as T);
          } else if(operation>=41&&operation<=44&&frame.message===0x3f){
            const p=frame.payload;if(p.length!==182||p[0]!==17||p[1]!==1||p[2]>31||p[3]>64||p[4]>1||p[5]>1||p[6]>1)throw Error('Invalid performance response.');
            const config=performanceFromWords(Array.from({length:56},(_,i)=>decodeU21(p.slice(14+i*3,17+i*3))));
            finish(undefined,{config,step:p[2],notes:p[3],running:!!p[4],limited:!!p[5],external:!!p[6],bpm10:decodeU14(p.slice(7,9)),skipped:decodeU21(p.slice(9,12)),full:decodeU14(p.slice(12,14))} as T);
          } else if(operation===99&&frame.message===0x5f){
            const p=frame.payload;
            if(p[0]!==17||p.length!==1+3*matrixWords)throw Error("Invalid SkyBow matrix reply.");
            this.matrixSupport=true;
            finish(undefined,validateMatrix(Array.from({length:matrixWords},(_,i)=>decodeU21(p.slice(1+3*i,4+3*i))),fxSourceIds,fxTargetIds) as T);
          } else if(operation===98&&frame.message===0x5f){
            finish(undefined,decodeJiState(frame.payload) as T);
          } else if(operation>=30&&operation<=35&&frame.message===0x3d){
            const p=frame.payload,modern=p[1]===wavetableEngine&&p[8]===wavetableSchema;
            const size=9+p[7]*3,total=modern?decodeU14(p.slice(size,size+2)):undefined;
            if(p.length<9||p[0]!==17||!(p[1]>=2&&p[1]<=5&&p[8]===2||p[1]===wavetableEngine&&(modern||p[8]===15))||p[2]>1||p[3]>1||p[7]>64||p.length!==size+(modern?2:0)||(total!==undefined&&(total<wavetableWordCount||total>maxWordCount))||(operation===33&&(decodeU21(p.slice(4,7))!==decodeU21(data.slice(0,3))||p[7]!==data[3])))throw Error("Invalid Advanced engine response.");
            finish(undefined,{engine:p[1],state:p[2],busy:!!p[3],total,words:Array.from({length:p[7]},(_,i)=>decodeU21(p.slice(9+i*3,12+i*3)))} as T);
          } else if((operation>=20&&operation<=27||operation===81)&&frame.message===(operation===26?0x3c:0x3b)){
            if(operation===26){const p=frame.payload;if(p[0]!==17||p.length!==2+3*p[1]||p[1]>64)throw Error("Invalid sample chunk.");const values=Array.from({length:p[1]},(_,i)=>decodeU21(p.slice(2+3*i,5+3*i))-32768);if(values.some(v=>v<-32768||v>32767))throw Error("Invalid sample PCM.");finish(undefined,values as T);}
            else finish(undefined,decodeSample(frame.payload) as T);
          } else if(frame.message===0x42&&operation===56){const p=frame.payload;if((p.length!==5&&p.length!==6)||p[0]!==17)throw Error('Invalid mono response.');this.mono=validateMono({flags:p[1],glideMs:decodeU21(p.slice(2,5)),poly:p[5]});finish(undefined,this.mono as T);
          } else if (frame.message === (operation === 8 ? 0x36 : (operation===28||operation===45||operation===72) ? 0x35 : operation>=16 ? 0x39 : operation>=12 ? 0x38 : operation>=10 ? 0x37 : 0x35)) { if(operation>=16&&operation!==28&&operation!==45&&operation!==72){this.modulation=decodeModulation(frame.payload);this.settingCount=(frame.payload.length-1)/3-66;finish(undefined,this.modulation as T);}else if(operation>=12&&operation!==28&&operation!==45&&operation!==72){this.motion=decodeMotion(frame.payload);finish(undefined,this.motion as T);}else if(operation>=10&&operation!==28&&operation!==45&&operation!==72){this.fx=decodeFx(frame.payload);this.fxSchema=frame.payload[0];finish(undefined,this.fx as T);}else if(operation===8){const e=decodePhysicalExpression(frame.payload);publishMeter(e.peak??0,e.limiter??1);finish(undefined,e as T);}else {const state=decodePhysicalState(frame.payload);finish(undefined,{...state,preset:{...state.preset,matrix:this.matrix,mono:this.mono,controllerRoutes:this.controllerRoutes,sample:this.sample,modulation:this.modulation,effects:this.fx,tiltRoutes:this.motion.tiltRoutes}} as T);} }
        } catch (error) { finish(error instanceof Error ? error : Error("Invalid synth response.")); }
      });
      void this.transport.send(encodeDefaultPresetSyncFrame(0x34, transaction, [17, operation, ...data]))
        .catch(error => finish(error instanceof Error ? error : Error("Could not reach the board.")));
    });
  }
}
