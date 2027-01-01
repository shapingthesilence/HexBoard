import {voiceSource,voiceTarget,validateMatrix,curveReader,rackCell,rackIndex,rackCellCount,cellOf,routeCurve,connectionScale} from './physicalMatrixData.ts';
import {driveModel,driveName} from './stringDrive.ts';
import {playingDepth,routeDepth,routeRange} from './physicalRoutes.ts';
import {physicalIds,sourceNames,Range,fromPhysical,lfoBank,rangeCount,readSource,validWord,wordDepth,wordRange} from './modulation.ts';
import {extensions,extStride,extensionWord,partnerAlone,partnerPan,panCentre,springSource,sweepTarget,pairPitch,keyRoutes,keyRanges,keyRangeWords,keySource,contourRoutes,contourWord,coarseTarget,coarseSpan,pitchSettingDefaults,pitchSpringUpgrade,pitchWords,settingsRangeWords,springLegacyDirection,springRowDefaults,springUpgrade,validSettingsRanges} from './modSpring.ts';
import {type MonoConfig,validateMono} from "./mono.ts";
export function ringSeconds(value:number,loss=0) {
  const v=value/65535,stretch=Math.max(0,5*v-4);
  return .15*Math.exp(4.38202663*v+1.61*stretch-2.5*loss*(1-stretch));
}
export function releaseSeconds(value:number) { const v=value/65535; return v<=.8 ? .03+.7125*v : .6*Math.exp((14.978661+5*1.61)*(v-.8)); }
export function releaseDescription(value:number) { const t=releaseSeconds(value); return t<1 ? `${Math.round(t*1000)} ms` : `${t.toFixed(2)} s`; }
export const physicalParameters = [
  { id: 0, name: "Ring time", describe: (v: number) => `${(ringSeconds(v)).toFixed(2)} s`, behavior: "Longer ring" },
  { id: 1, name: "Material loss", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "More damping" },
  { id: 2, name: "Striker hardness", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Harder attack", strike: true },
  { id: 3, name: "Release time", describe: (v: number) => releaseDescription(v), behavior: "Longer release" },
  { id: 4, name: "Strike position", describe: (v: number) => `${Math.round(5 + 90 * v / 65535)}% along string`, behavior: "Pluck toward bridge", strike: true },
  { id: 5, name: "Left pickup", describe: (v: number) => `${Math.round(5 + 90 * v / 65535)}% along string`, behavior: "Pickup toward bridge" },
  { id: 6, name: "Stiffness", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "More metallic" },
  { id: 7, name: "Volume", describe: (v: number) => `${(-12 + 36 * v / 65535).toFixed(1)} dB`, behavior: "" },
  { id: 8, name: "Contact mode", describe: (v: number) => ["Off", "Bounce", "Rattle", "Mute", "Marbles"][Math.round(v * 4 / 65535)], behavior: "" },
  { id: 9, name: "Clearance", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "More space above string" },
  { id: 10, name: "Contact mass", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Heavier object" },
  { id: 11, name: "Gravity", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Faster return" },
  { id: 12, name: "Striker resonance", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "More striker ringing" },
  { id: 13, name: "Contact damping", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Less bounce" },
  { id: 14, name: "Right pickup", describe: (v: number) => `${Math.round(5 + 90 * v / 65535)}% along string`, behavior: "Pickup toward bridge" },
  { id: 15, name: "Stereo width", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Wider stereo" },
  { id: 16, name: "Contact strength", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Stronger impacts" },
  { id: 17, name: "Marbles", describe: (v: number) => v === 0 ? "Off" : `${(.5 + 29.5 * v / 65535+30*Math.pow(Math.max(0,(v/65535-.8)/.2),2)).toFixed(1)}/s average`, behavior: "More marbles" },
  { id: 18, name: "Drop center", describe: (v: number) => `${Math.round(5+90*v/65535)}% along string`, behavior: "Drops toward bridge" },
  { id: 19, name: "Drop spread", describe: (v: number) => `${Math.round(90*v/65535)}% of string`, behavior: "Wider drop region" } ,{ id: 20, name: "Timing randomness", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Less regular timing" } ,{id:21,name:"Excitation mode",describe:(v:number)=>exciterNames[exciterKind(v)],behavior:""}
 ,{id:22,name:"Bow force",describe:(v:number)=>`${Math.round(v/65535*100)}%`,behavior:"More bow pressure"}
 ,{id:23,name:"Bow speed",describe:(v:number)=>`${Math.round(v/65535*100)}%`,behavior:"Faster bow"},
  { id: 24, name: "Marble hardness", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Harder marble impacts" },
  { id: 25, name: "Marble resonance", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "More marble ringing" },
  { id: 26, name: "Drive", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "More saturation per string" },
  { id: 27, name: "Saturation character", describe: (v: number) => driveName(driveModel(v)), behavior: "" },
  { id: 28, name: "Irregularity", describe: (v: number) => `${Math.round(v/65535*100)}%`, behavior: "More pitch wandering" },
  { id: 29, name: "Touch", describe: (v: number) => `${Math.round(v / 65535 * 100)}%`, behavior: "Stronger harmonic touch" },
  { id: 30, name: "Coupling", describe: (v: number) => `${Math.round(v/65535*100)}%`, behavior: "More energy exchanged between strings" },
  { id: 31, name: "Contact starts", describe:(v:number)=>v>32767?"Note off":"Note on", behavior:"" },
  { id: 32, name: "Direct sample", describe:(v:number)=>`${Math.round(v/65535*100)}%`, behavior:"More direct sample" },
] as const;
export const negativePhysicalBehaviors = ["Shorter ring", "Less damping", "Softer attack", "Shorter release", "Pluck toward nut", "Pickup toward nut", "Softer string", "", "", "Less space above string", "Lighter object", "Slower return", "Softer collisions", "More bounce", "Pickup toward nut", "Toward mono", "Weaker impacts", "Fewer marbles", "Drops toward nut", "Narrower drop region", "More regular timing", "", "Less bow pressure", "Slower bow", "Softer marble impacts", "Less marble ringing", "Cleaner bridge"];
/** Modulation sources, named the same in every Advanced engine editor. */
export const physicalSources=physicalIds.map(id=>sourceNames[id]);
// The velocity engines players choose. Sounds saved with a retired one (1-3:
// Expressive Strike, Distance Window, Peak Gesture) open with Threshold Strike.
export const velocityEngines = [
  { id: 0, name: "Threshold Strike", hint: "Threshold timing · dynamic strikes", standard: true,
    about: "Measures how fast the key travels between two depths. Even, dependable dynamics for most playing." },
  { id: 4, name: "Fixed Velocity", hint: "Constant attack and release · continuous pressure",
    about: "Every note starts at the same level. Shape the sound with pressure instead, as for bowed or blown sounds." }
] as const;
export type PhysicalVelocityEngine = typeof velocityEngines[number]["id"];
/** An engine id as stored or reported, as the engine a player can choose. */
export const offeredVelocityEngine = (id: unknown): PhysicalVelocityEngine => id === 4 ? 4 : 0;
/** The rack's sources, by their Physical Strings ids: tilt X/Y, LFO, joystick, expression and Mod Spring. */
export const fxSourceIds=[3,4,6,7,8,9,11];
export const fxSourceCount=fxSourceIds.length;
// Mirrors Advanced src/synth/fx_rack.h: effects 1-4 use rows 0-3, row 4 is
// Resonant body, Filter (5) row 5, Ensemble (6) row 6, EQ (7) row 7 and Bitcrusher
// (8) row 9. Row 8 holds what every sound has whatever its rack contains:
// input gain, room size and the two tilt sources' polarity. Rows 10 and 11
// carry the rest of the EQ, the output gain and Pressure's smoothing; row 12 the shelves' Q, the
// bypass switches and Mod Spring's direction; row 13 the rest of Mod Spring.
// Rows 14 and 15 are the Delay (9): any eight of the nine effects fit the rack.
// The Delay's time, feedback, mix and tone (56 to 59) come last: new targets
// are appended, so earlier routes and SkyBow's matrix cells keep their places.
// Each target adds 21 bytes to the rack write, and a frame sent to the board
// must stay within 750 bytes (Advanced src/app/web_control.cpp): with
// these it is 707 (client.ts, fxWriteFrameBytes), room for two more.
export const fxTargetIds=[0,1,4,5,6,8,9,10,12,13,14,20,21,22,24,25,32,36,37,38,56,57,58,59];
export const fxSlotCount=8,fxEffectCount=9,fxRowCount=16,fxRouteCount=fxTargetIds.length*fxSourceCount;
if(rackCellCount!==fxRouteCount)throw Error("SkyBow's matrix must address every rack connection.");
export const fxEq=7,fxCrusher=8,fxDelay=9,fxSharedRow=8,fxCrusherRow=9,fxDelayRow=14,fxDelayRow2=15;
export const fxShared={inputGain:0,roomSize:1,tiltX:2,tiltY:3} as const;
/** The effect id that names the shared row's values in the helpers below. */
export const sharedFx=0;
export const fxRow=(id:number)=>id===sharedFx?fxSharedRow:id===fxDelay?fxDelayRow:id===fxCrusher?fxCrusherRow:id>=5?id:id-1;
// 19: decay runs 50 ms to 8 s on an exponential knob, Room size is its own
// value, and the rack gained EQ, input gain and tilt polarity.
// 20: Bitcrusher, a four-band EQ with its own corners and widths, output gain
// in the rack, input gain as a modulation target, and resonance from Q 0.3.
// 21: a bypass switch on every effect, Q on both EQ shelves (second order),
// and Mod Spring as the sixth source with its settings.
// 22: LFO 2 as the seventh source.
// 24: the Delay's Ping-pong R, Offset and Right side, in row 15's spare words; the layout is 23's.
// 23: the Delay, as the ninth effect, with two more value rows.
// 25: the Delay's mode word is Ping-pong, a centred knob whose middle and ends are the three modes it held.
export const roomFxSchema = 25;
/** Firmware 1.0.9 and 1.0.10: the Delay's sides, with Ping-pong off or full. */
export const sidesFxSchema = 24;
/** Firmware 1.0.8: the Delay, without its sides. */
export const delayFxSchema = 23;
export const fxInputUnity=41285;
/** Where each EQ setting and the output gain live: [row, column]. */
export const eqCells={lowGain:[7,0],bell1Gain:[7,1],bell1Hz:[7,2],highGain:[7,3],lowHz:[10,0],highHz:[10,1],bell1Q:[10,2],bell2Gain:[10,3],bell2Hz:[11,0],bell2Q:[11,1],lowQ:[12,0],highQ:[12,1]} as const;
export const fxOutputCell=[11,2] as const;
/** How slowly held pressure moves this sound: 0 is the quickest, as every sound before it. */
export const fxPressureCell=[11,3] as const;
export const pressureSmoothingMs=(word:number)=>8*2**(6.643856*word/65535);
export function pressureSmoothingPatch(rack:FxRack,word:number):FxRack{const values=rack.values.map(row=>[...row]);values[fxPressureCell[0]][fxPressureCell[1]]=word;return {...rack,values};}
/** One bypass bit per effect (bit id − 1). */
export const fxBypassCell=[12,2] as const;
export const fxBypassed=(rack:{values:number[][]},id:number)=>((rack.values[fxBypassCell[0]]?.[fxBypassCell[1]]??0)>>(id-1)&1)===1;
export function fxBypassPatch(rack:FxRack,id:number,bypassed:boolean):FxRack{const values=rack.values.map(row=>[...row]),bit=1<<(id-1),mask=values[fxBypassCell[0]][fxBypassCell[1]];values[fxBypassCell[0]][fxBypassCell[1]]=bypassed?mask|bit:mask&~bit;return {...rack,values};}
/** Filter resonance at Q 0.5, the lowest it went before schema 20. */
export const fxFilterDefaultResonance=10196;
/** Stored tilt polarity: bipolar, then the three unipolar readings. */
export const tiltPolarities=["Bipolar","Either way","Positive tilt only","Negative tilt only"] as const;
export interface FxRack { room?: true; order: number[]; values: number[][]; steps:number[]; routes?:number[] }
// Every band flat: bells at 500 Hz and 1.5 kHz, corners at 200 Hz and 4 kHz,
// Q 0.9. The last row also holds the output gain (unity) and Pressure's smoothing.
export const eqDefaults=()=>[32768,32768,27626,32768];
export const eqDefaults2=()=>[35208,32768,21928,32768];
export const eqDefaults3=()=>[39643,21928,fxInputUnity,0];
// Shelf Q 0.71 (the steepest shelf with no overshoot), nothing bypassed, and
// Mod Spring reaching both ways.
export const eqShelfQDefault=29618;
export const eqDefaults4=()=>[eqShelfQDefault,eqShelfQDefault,0,0];
// 8 bits at 11 kHz, fully wet.
export const crusherDefaults=()=>[30583,45254,65535,0];
export const sharedFxDefaults=()=>[fxInputUnity,65535,0,0];
// Delay (fx_rack.h). Row 14: Time (10 ms to 3 s), Feedback, Mix and Tone, at
// 300 ms, 38%, a quarter wet and flat. Row 15: Sync (0 or 1). With Sync on, Time
// picks a note length instead: its travel is shared equally among the
// thirteen. Row 15 also holds three centred knobs, each stored about its middle
// (0 is the middle: the knob is the word with its top bit flipped). Ping-pong:
// left of centre the repeats bounce between the sides starting on the left,
// right of centre on the right, and the further it is turned the further they
// swing. It was a choice of three up to firmware 1.0.10, and those words, 1
// and 2, still mean fully left and fully right. Offset:
// right of centre the right side is heard late, left of centre the left, by
// up to 30 ms. Skew: right of centre the right side's repeats take longer
// than the left's, left of centre the left's; Time is the shorter side's.
// Free, Skew moves smoothly up to twice as long; with Sync on it steps the
// longer side through the next three note lengths after Time's.
export const delayDefaults=()=>[39079,26000,16384,32768];
export const delayDefaults2=()=>[0,0,0,0];
export const delaySync=0,delayPingPong=1,delayOffset=2,delaySkew=3,delayMaxFeedback=.97;
type DelayRack={values:number[][]};
const delayCell=(rack:DelayRack,column:number)=>rack.values[fxDelayRow2]?.[column]??0;
/** A centred knob's position (0 to 65535, 32768 in the middle) from its stored word, and back. */
export const delayKnob=(word:number)=>(word^0x8000)&0xffff;
/** A centred knob's turn: -1 fully left, 0 at the middle, 1 fully right. */
export const delayTurn=(word:number)=>{const turn=delayKnob(word)-32768;return turn<=-32767?-1:turn/32767;};
/** Ping-pong's knob from its stored word, and back: the ends keep the words they had as modes, and the two steps those words would be read as the middle. */
export const delayPingPongKnob=(word:number)=>word===1?0:word===2?65535:delayKnob(word);
export const delayPingPongWord=(knob:number)=>{const word=delayKnob(knob);return knob<=0?1:knob>=65535?2:word<=2?0:word;};
/** How far the repeats swing: -1 fully from the left, 0 not at all, 1 fully from the right. */
export const delayPingPongTurn=(word:number)=>delayTurn(delayKnob(delayPingPongKnob(word)));
export const delayPingPongText=(word:number)=>{const turn=delayPingPongTurn(word);return turn?`${turn>0?"R":"L"} ${Math.max(1,Math.round(100*Math.abs(turn)))}%`:"Off";};
/** The nearest setting on firmware up to 1.0.10, which has it off or full (and up to 1.0.8 only from the left). */
export const delayPingPongWhole=(word:number,right=true)=>{const turn=delayPingPongTurn(word);return Math.abs(turn)<.5?0:turn<0?1:right?2:0;};
export const delayOffsetLongestMs=30;
/** How late the right side (positive) or the left (negative) is heard, in ms. */
export const delayOffsetMs=(word:number)=>delayOffsetLongestMs*delayTurn(word);
export const delayOffsetText=(word:number)=>{const ms=delayOffsetMs(word);return ms?`${ms>0?"R":"L"} ${Math.abs(ms).toFixed(1)} ms`:"Off";};
export const delaySkewSteps=7,delaySkewNone=3;
/** The step (0 to 6; 3 is none) a Skew word picks with Sync on, and the word at the middle of a step's share of the knob. */
export const delaySkewStep=(word:number)=>Math.floor(delayKnob(word)*delaySkewSteps/65536);
export const delaySkewStepWord=(step:number)=>delayKnob(Math.floor((2*step+1)*65536/(2*delaySkewSteps)));
/** An Offset is heard from further back than the late side's line feeds itself: one more read each block. */
export const delayHeardLate=(rack:DelayRack)=>delayCell(rack,delayOffset)!==0;
/** Whether a rack uses what firmware 1.0.10's Delay lacks: Ping-pong part of the way. */
export const delayUsesPart=(rack:DelayRack)=>delayCell(rack,delayPingPong)>2;
/** Whether a rack uses what firmware 1.0.8's Delay lacks: Ping-pong from the right or part of the way, Offset or Skew. */
export const delayUsesSides=(rack:DelayRack)=>delayCell(rack,delayPingPong)>1||delayCell(rack,delayOffset)!==0||delayCell(rack,delaySkew)!==0;
export const delayDivisions=["1/32","1/16 triplet","1/16","1/8 triplet","Dotted 1/16","1/8","1/4 triplet","Dotted 1/8","1/4","1/2 triplet","Dotted 1/4","1/2","1 bar"] as const;
/** The note length (1 to 13) a Time word picks with Sync on, and the word at the middle of a length's share of the knob. */
export const delayDivision=(word:number)=>1+Math.floor(Math.max(0,Math.min(65535,word))*delayDivisions.length/65536);
export const delayDivisionWord=(division:number)=>Math.floor((2*division-1)*65536/(2*delayDivisions.length));
export const delaySynced=(rack:{values:number[][]})=>(rack.values[fxDelayRow2]?.[delaySync]??0)>0;
/** Each division's length in twenty-fourths of a beat. */
export const delayBeats24=[3,4,6,8,9,12,16,18,24,32,36,48,96];
export const delaySeconds=(word:number)=>.01*2**(8.228819*word/65535);
export const delayTimeWord=(seconds:number)=>Math.round(65535*Math.max(0,Math.min(1,Math.log2(seconds/.01)/8.228819)));
/** A division's time at a tempo: one too long for the delay's three seconds plays at half its length, and half again if need be. */
export function delaySyncSeconds(division:number,bpm:number){let seconds=delayBeats24[division-1]*2.5/Math.max(40,Math.min(240,bpm));while(seconds>3)seconds/=2;return seconds;}
export const delayLowHz=(word:number)=>word>=32768?20000:20000*2**(-10.643856*(.5-word/65535));
export const delayHighHz=(word:number)=>word<=32768?20:20*2**(13.287712*(word/65535-.5));
/** Skew's longer side: the note length that many places after Time's with Sync on, or Time up to twice over, never past three seconds. */
export const delaySkewDivision=(division:number,word:number)=>Math.min(delayDivisions.length,division+Math.abs(delaySkewStep(word)-delaySkewNone));
export const delaySkewSeconds=(seconds:number,word:number)=>Math.min(3,seconds*(1+delayTurn(word)**2));
/** What Skew reads: the side whose repeats take longer and its time, a note length with Sync on. */
export function delaySkewText(rack:DelayRack,word=delayCell(rack,delaySkew)){
  const synced=delaySynced(rack),time=rack.values[fxDelayRow]?.[0]??0;
  if(synced?delaySkewStep(word)===delaySkewNone:word===0)return "Same";
  const side=(synced?delaySkewStep(word)>delaySkewNone:delayKnob(word)>32768)?"R":"L";
  if(synced)return `${side} ${delayDivisions[delaySkewDivision(delayDivision(time),word)-1]}`;
  const seconds=delaySkewSeconds(delaySeconds(time),word);return `${side} ${seconds<1?`${Math.round(seconds*1000)} ms`:`${seconds.toFixed(2)} s`}`;
}
export const defaultFx = (): FxRack => ({room:true,order:[],routes:Array(fxRouteCount).fill(0),steps:Array.from({length:16},(_,i)=>i%2?0:65535),values:[[20000,16000,0,0],[24000,48589,35535,65535],[26214,35000,6000,47],[18000,22000,18000,0],[0,32768,32768,18000],[65535,fxFilterDefaultResonance,65535,0],ensembleDefaults(),eqDefaults(),sharedFxDefaults(),crusherDefaults(),eqDefaults2(),eqDefaults3(),eqDefaults4(),springRowDefaults(),delayDefaults(),delayDefaults2()]});
// Mix 50%, width, voices (0: Duo, 1: Quad) and rate ×1.
export const ensembleDefaults=()=>[32768,52000,0,32768];
// A control is a parameter of its own effect's row unless `shared` puts it in
// the shared row (Room size sits with the reverb but belongs to every rack).
export const effectTypes = [
  {id:1,name:"Distortion",controls:["Drive","Mix","Output"],params:[0,1,3]},
  {id:2,name:"Reverb",controls:["Amount","Decay","Room size","Tone","Width"],params:[0,1,fxShared.roomSize,2,3],shared:[2]},
  {id:3,name:"Volume Steps",controls:["Tempo","Depth","Smoothing"]},
  {id:4,name:"Chorus",controls:["Mix","Rate","Depth"]},
  {id:5,name:"Filter",controls:["Cutoff","Resonance","Mix"]},
  {id:6,name:"Ensemble",controls:["Mix","Width","Rate"],params:[0,1,3]},
  {id:7,name:"EQ",controls:[]},
  {id:8,name:"Bitcrusher",controls:["Bit depth","Sample rate","Mix"]},
  {id:9,name:"Delay",controls:["Time","Feedback","Mix","Tone"]}
] as {id:number;name:string;controls:string[];params?:number[];shared?:number[]}[];
export const effectName=(id:number)=>id===sharedFx?"Rack":effectTypes[id-1].name;
// Reverb decay and room size, as the board maps them (fx_rack.h).
export const roomDecaySeconds=(word:number)=>.05*2**(7.321928*word/65535);
export const roomDecayWord=(seconds:number)=>Math.round(65535*Math.max(0,Math.min(1,Math.log2(seconds/.05)/7.321928)));
export const roomScale=(word:number)=>.1+.9*word/65535;
/** Input gain: silence at 0, unity at fxInputUnity, +12 dB at full scale. */
export const inputGainDb=(word:number)=>word===0?-Infinity:word===fxInputUnity?0:20*Math.log10(4*(word/65535)**3);
export const gainText=(word:number)=>{const db=inputGainDb(word);return db===-Infinity?"−∞ dB":`${db>0?"+":db<0?"−":""}${Math.abs(db).toFixed(1)} dB`;};
/** The stored word for a gain in dB (−∞ to +12 dB). */
export const gainWord=(db:number)=>db===-Infinity?0:Math.abs(db)<.005?fxInputUnity:Math.round(65535*Math.max(0,Math.min(1,Math.cbrt(10**(db/20)/4))));
export const eqGainDb=(word:number)=>(2*word/65535-1)*12.0412;
export const eqGainWord=(db:number)=>Math.round(65535*Math.max(0,Math.min(1,(db/12.0412+1)/2)));
// Bells run 40 Hz to 16 kHz, the low shelf's corner 40 to 800 Hz, the high
// shelf's 1 to 16 kHz, and bell width Q 0.3 to 8.
const octaveMap=(lowest:number,octaves:number)=>({value:(word:number)=>lowest*2**(octaves*word/65535),word:(value:number)=>Math.round(65535*Math.max(0,Math.min(1,Math.log2(value/lowest)/octaves)))});
export const eqBell=octaveMap(40,8.643856),eqLow=octaveMap(40,4.321928),eqHigh=octaveMap(1000,4),eqQ=octaveMap(.3,4.736966);
/** Shelf Q runs 0.3 to 2; above 0.71 the shelf overshoots at its corner. */
export const eqShelfQ=octaveMap(.3,2.736966);
/** Filter resonance as Q: 0.3 to 8 on an exponential knob. */
export const filterQ=(word:number)=>.3*2**(4.736966*Math.max(0,Math.min(1,word/65535)));
/** The word that keeps the Q a resonance had on the linear 0.5 to 8 knob (before schema 20). */
export const filterResonanceFromLinear=(word:number)=>Math.round(65535*Math.max(0,Math.min(1,Math.log2((.5+7.5*word/65535)/.3)/4.736966)));
/** The bell word at the frequency the single mid band's 200 Hz to 8 kHz knob held. */
const eqBellFromMid=(word:number)=>Math.round(65535*(2.321928+5.321928*word/65535)/8.643856);
export const crusherBits=(word:number)=>1+15*word/65535;
export const crusherHz=(word:number)=>500*2**(6.462707*word/65535);
export const hzText=(hz:number)=>hz>=10000?`${(hz/1000).toFixed(1)} kHz`:hz>=1000?`${(hz/1000).toFixed(2)} kHz`:`${Math.round(hz)} Hz`;
export const ensembleVoices=["Duo","Quad"] as const;
// Mirrors Advanced src/synth/fx_rack.h. Drive is 0 to +48 dB into the shaper;
// the board also turns the shaped signal down as Drive rises, so the knob
// changes character more than loudness. Output then trims it by 18 dB either
// way around 32768. A stored 0 (sounds saved before Output existed) is unity.
export const distortionDriveDb=48.165,distortionOutputDb=18.062,distortionOutput=3,distortionUnity=32768;
const isDistortionOutput=(id:number,param:number)=>id===1&&param===distortionOutput;
/** The knob position for a stored rack value, and the value to store for a knob position. */
export const fxKnobValue=(id:number,param:number,stored:number)=>isDistortionOutput(id,param)&&stored===0?distortionUnity:stored;
export const fxStoredValue=(id:number,param:number,knob:number,rack?:{values:number[][]})=>isDistortionOutput(id,param)?Math.max(1,knob):id===fxDelay&&param===0&&rack&&delaySynced(rack)?delayDivisionWord(delayDivision(knob)):knob;
/** Where a double-click returns an effect knob, when that is not its minimum. */
export const fxNeutral=(id:number,param:number)=>isDistortionOutput(id,param)?distortionUnity:id===sharedFx?sharedFxDefaults()[param]:id===fxCrusher?crusherDefaults()[param]:id===fxDelay&&param===3?32768:undefined;
export function validateFx(value: unknown): FxRack {
  const f=value as FxRack;
  if(!f || !Array.isArray(f.order) || f.order.length>fxSlotCount || new Set(f.order).size!==f.order.length || f.order.some(id=>!Number.isInteger(id)||id<1||id>fxEffectCount) || !Array.isArray(f.values) || ![5,6,7,9,12,14,fxRowCount].includes(f.values.length) || f.values.some(row=>!Array.isArray(row)||row.length!==4||row.some(v=>!Number.isInteger(v)||v<0||v>65535)))throw Error("Invalid effect rack.");
  const steps=f.steps??defaultFx().steps;if(!Array.isArray(steps)||steps.length!==16||steps.some(v=>!Number.isInteger(v)||v<0||v>65535))throw Error("Invalid volume steps.");
  // Earlier racks gain a bypass-neutral filter and default ensemble; new
  // targets are appended, so earlier routes keep their positions.
  const values=f.values.map(row=>[...row]),stored=values.length;if(values.length===5)values.push([65535,0,65535,0]);if(values.length===6)values.push(ensembleDefaults());
  if(values[5][3]>2)throw Error("Invalid filter mode.");if(values[6][2]>1)throw Error("Invalid ensemble voices.");
  // Racks before schema 21 had five sources a target (70, 80 or 100 routes)
  // and schema 21 six (120 routes): each target gains an unrouted Mod Spring
  // and LFO 2 as needed, and new targets are appended. Racks from before the
  // Delay's targets have seven sources and twenty targets (140 routes).
  const given=f.routes??[],width=!Array.isArray(given)?0:[70,80,100].includes(given.length)?5:given.length===120?6:given.length===140?fxSourceCount:0;
  const widened=width?Array.from({length:given.length/width},(_,t)=>[...given.slice(t*width,t*width+width),...Array(fxSourceCount-width).fill(0)]).flat():undefined;
  const routes=widened?[...widened,...Array(fxRouteCount-widened.length).fill(0)]:f.routes??Array(fxRouteCount).fill(0);if(!Array.isArray(routes)||routes.length!==fxRouteCount||routes.some((v,i)=>!validWord(v,fromPhysical(fxSourceIds[i%fxSourceCount]))))throw Error("Invalid global FX modulation.");
  const convertedRoutes = [...routes];
  if (f.room !== undefined && f.room !== true) throw Error("Invalid reverb settings.");
  if (!f.room) {
    // Convert older browser sounds from feedback/damping to seconds and tone.
    const [amount, size, damping] = values[1];
    const seconds = Math.min(8, -.49858015993326527 / Math.log(.45 + .5 * size / 65535));
    values[1] = [amount, Math.round((seconds - .2) / 7.8 * 65535), 65535 - damping, 65535];
    const toneRoute = fxTargetIds.indexOf(6) * fxSourceIds.length;
    for (let i = toneRoute; i < toneRoute + fxSourceIds.length; ++i) convertedRoutes[i] = -convertedRoutes[i] || 0;
  }
  if(stored<9){
    // Racks saved before schema 19 had decay on a linear 0.2 to 8 s knob and a
    // room that shrank with it below one second. Keep both as they sounded.
    const seconds=.2+7.8*values[1][1]/65535;
    values[1][1]=roomDecayWord(seconds);
    values.push(eqDefaults(),sharedFxDefaults());
    values[fxSharedRow][fxShared.roomSize]=Math.round(65535*(Math.max(.2,Math.min(1,seconds))-.1)/.9);
  }
  if(stored<14)values.push(...(stored<12?[]:[eqDefaults4(),springRowDefaults()]));
  if(stored<12){
    // Before schema 20 resonance was linear from Q 0.5 and the EQ's one bell
    // spanned 200 Hz to 8 kHz. Keep the Q and the frequency they held.
    values[5][1]=filterResonanceFromLinear(values[5][1]);
    if(stored===9)values[7][2]=eqBellFromMid(values[7][2]);
    values.push(crusherDefaults(),eqDefaults2(),eqDefaults3(),eqDefaults4(),springRowDefaults());
  }
  // Racks from before the Delay take its defaults.
  if(values.length<fxRowCount)values.push(delayDefaults(),delayDefaults2());
  if(values[fxDelayRow2][delaySync]>1)throw Error("Invalid delay settings.");
  if(values[fxSharedRow][fxShared.tiltX]>3||values[fxSharedRow][fxShared.tiltY]>3)throw Error("Invalid tilt polarity.");
  if(values[fxBypassCell[0]][fxBypassCell[1]]>=1<<fxEffectCount)throw Error("Invalid effect bypass.");
  if(values[13][0]>2||values[12][3]>2)throw Error("Invalid Mod Spring settings.");
  return {room:true,order:[...f.order],values,steps:[...steps],routes:convertedRoutes};
}
/** `rack` gives a value its context: the Delay's Time reads as a note length while its Sync is on. */
export function effectDescription(id:number,index:number,value:number,rack?:{values:number[][]}) {
  const v=value/65535;
  if(id===1 && index===0)return `+${(distortionDriveDb*v).toFixed(1)} dB`;
  if(isDistortionOutput(id,index)){const db=value===0?0:(value-distortionUnity)/32767*distortionOutputDb;return `${db>0?"+":db<0?"−":""}${Math.abs(db).toFixed(1)} dB`;}
  if(id===2&&index===1){const s=roomDecaySeconds(value);return s<1?`${Math.round(s*1000)} ms`:`${s.toFixed(s<3?2:1)} s`;}
  if(id===sharedFx&&index===fxShared.roomSize)return `${Math.round(roomScale(value)*100)}%`;
  if(id===sharedFx&&index===fxShared.inputGain)return gainText(value);
  if(id===fxCrusher&&index===0)return `${crusherBits(value).toFixed(1)} bits`;
  if(id===fxCrusher&&index===1)return hzText(crusherHz(value));
  if(id===fxDelay&&index===0&&rack&&delaySynced(rack))return delayDivisions[delayDivision(value)-1];
  if(id===fxDelay&&index===0){const s=delaySeconds(value);return s<1?`${Math.round(s*1000)} ms`:`${s.toFixed(2)} s`;}
  if(id===fxDelay&&index===1)return `${Math.round(v*100*delayMaxFeedback)}%`;
  if(id===fxDelay&&index===3)return Math.abs(value-32768)<262?"Flat":value<32768?`Dark · ${hzText(delayLowHz(value))}`:`Thin · ${hzText(delayHighHz(value))}`;
  if(id===5&&index===1)return `Q ${filterQ(value).toFixed(2)}`;
  if(id===3&&index===0)return `${Math.round(40+200*v)} BPM`;
  if(id===4 && index===1)return `${(.1+2.9*v).toFixed(2)} Hz`;
  if(id===6 && index===3)return `×${(2**(2*(v-.5))).toFixed(2)}`;
  if(id===5 && index===0){const hz=20*2**(9.813781*v);return hz>=1000?`${(hz/1000).toFixed(1)} kHz`:`${Math.round(hz)} Hz`;}
  return `${Math.round(v*100)}%`;
}
export function modulationRouteCount(routes:number[],source:number){return routes.filter((v,i)=>i%2===source&&v!==0).length;}
export interface ModulationSources { settings:number[]; routes:number[] }
// 18-word Modulators layout: words 6/16/17 are attack/decay/release curves (32768 straight).
// Physical Strings follows them with Pitch, its ten route depths and Mod
// Spring's 33 (see pitchWords in modSpring.ts).
export {contourWord,contourRoutes};
export const singleModulationSettingCount=pitchWords.secondMod, previousModulationSettingCount=pitchWords.coarse,coarseSettingCount=pitchWords.touchNode,stringSettingCount=pitchWords.partnerTune,detailSettingCount=pitchWords.surface+1,customBodyWord=contourWord+1,bodyStart=customBodyWord+1,partnerSettingCount=extensionWord(sweepTarget),tuningSettingCount=partnerAlone,followSettingCount=partnerPan,panSettingCount=partnerPan+1,panRouteSettingCount=partnerPan+extStride,modulationSettingCount=panRouteSettingCount+extStride;
const extensionDefaults=[...[0,32768,0,22937,0,0,32768].flatMap(base=>[base,...Array(13).fill(32768),0,0]),0,...[panCentre,0].flatMap(base=>[base,...Array(13).fill(32768),0,0])];
const keyDefaults=[...Array(keyRanges-keyRoutes).fill(32768),...Array(keyRangeWords).fill(0),...extensionDefaults];
const contourDefaults=[...Array(12).fill(32768),0,0,...keyDefaults];
const shapeDefaults=[...Array(contourRoutes-contourWord).fill(0),...contourDefaults];
const routeDefaults=[...Array.from({length:8},()=>[...Array(12).fill(32768),0,0]).flat(),...shapeDefaults];
const detailDefaults=[2400,50,50,0,...routeDefaults],modeDefaults=[0,0,0,...detailDefaults],coarseDefaults=[coarseSpan,...Array(12).fill(32768),0,0,...modeDefaults];
/** Settings before connections had ranges. */
const unrangedSettingCount=pitchWords.ranges;
const modulatorDefaults=[14000,30000,42000,34000,0,0,32768,0,30000,0,65535,0,0,0,0,0,32768,32768];
const secondModDefaults=[...modulatorDefaults,...Array(68).fill(32768),...Array(settingsRangeWords).fill(0),...coarseDefaults];
export const defaultModulation = ():ModulationSources => ({
  settings:[...modulatorDefaults,...pitchSettingDefaults(),...secondModDefaults],routes:Array(66).fill(0)
});
export function modulationSeconds(v:number){return v===0?0:.001*Math.exp(9.903488*v/65535);}
export function modulationRate(v:number){return .05*Math.exp(5.991465*v/65535);}
export function validateModulation(value:unknown):ModulationSources {
  const legacy=value as ModulationSources;
  const m=legacy?.settings?.length===singleModulationSettingCount?
    {...legacy,settings:[...legacy.settings,...secondModDefaults]}:legacy?.settings?.length===unrangedSettingCount?
    {...legacy,settings:[...legacy.settings,...Array(settingsRangeWords).fill(0),...coarseDefaults]}:legacy?.settings?.length===previousModulationSettingCount?
    {...legacy,settings:[...legacy.settings,...coarseDefaults]}:legacy?.settings?.length===coarseSettingCount?
    {...legacy,settings:[...legacy.settings,...modeDefaults]}:legacy?.settings?.length===stringSettingCount?
    {...legacy,settings:[...legacy.settings,...detailDefaults]}:legacy?.settings?.length===detailSettingCount?
    {...legacy,settings:[...legacy.settings,...routeDefaults]}:legacy?.settings?.length===contourWord?
    {...legacy,settings:[...legacy.settings,...shapeDefaults]}:legacy?.settings?.length===contourRoutes?
    {...legacy,settings:[...legacy.settings,...contourDefaults]}:legacy?.settings?.length===keyRoutes?
    {...legacy,settings:[...legacy.settings,...keyDefaults]}:legacy?.settings?.length===extensions?
    {...legacy,settings:[...legacy.settings,...extensionDefaults]}:[partnerSettingCount,extensionWord(pairPitch),tuningSettingCount,followSettingCount,panSettingCount,panRouteSettingCount].includes(legacy?.settings?.length)?
    {...legacy,settings:[...legacy.settings,...extensionDefaults.slice(legacy.settings.length-extensions)]}:legacy;
  if(!m||!Array.isArray(m.settings)||m.settings.length!==modulationSettingCount||
    m.settings[pitchWords.partnerTune]>4800||m.settings[pitchWords.partnerMix]>100||
    m.settings[pitchWords.partnerTone]>100||m.settings[pitchWords.surface]>200||
    m.settings[pitchWords.touchNode]>7||(m.settings[pitchWords.partner]>4&&(m.settings[pitchWords.partner]<256||m.settings[pitchWords.partner]>511))||
    m.settings[customBodyWord]>1||m.settings[partnerAlone]>1||m.settings[partnerPan]>2*panCentre||m.settings.some((v,i)=>i>=236&&i<contourWord&&(i-236)%14<12&&!fxSourceIds.includes((i-236)%14)&&v!==32768)||m.settings[pitchWords.pickup]>3||
    m.settings[pitchWords.coarse]>2*coarseSpan||[8,21,27,31].some(id=>m.settings[pitchWords.spring+id]!==32768)||m.settings.some(v=>!Number.isInteger(v)||v<0||v>65535)||[7,10,14].some(i=>m.settings[i]!==0&&m.settings[i]!==65535)||m.settings[9]%13107!==0||
    [7,10,14].some(i=>![0,65535].includes(m.settings[pitchWords.secondMod+i]))||
    m.settings[pitchWords.secondMod+9]%13107!==0||
    [8,21,27,31].some(id=>m.settings.slice(pitchWords.secondRoutes+2*id,pitchWords.secondRoutes+2*id+2).some(v=>v!==32768))||
    !Array.isArray(m.routes)||m.routes.length!==66||!validSettingsRanges(m.settings)||m.routes.some((v,i)=>!validWord(v,fromPhysical(5+i%2)))||[8,21,27,31].some(id=>m.routes.slice(id*2,id*2+2).some(Boolean)))throw Error("Invalid envelope / LFO modulation.");
  return {settings:[...m.settings],routes:[...m.routes]};
}
export interface SampleLoop {mode:0|1|2;start:number;end:number;crossfade:number}
export const defaultSampleLoop=():SampleLoop=>({mode:0,start:0,end:0,crossfade:0});
// Parameter 21 selects the exciter. The original bow keeps the value earlier
// presets store (Clean bow); the stick-slip bow sits between (Natural bow).
// Firmware and DSP budget treat any value above 32767 as bowed.
// Plectrum and Brush share the Natural bow image and control pair.
export const exciterValues={strike:0,pluck:0x5304,felt:0x5301,double:0x5302,scrape:0x5303,plectrum:0xb501,brush:0xb502,tremolo:0xb510,reed:0xb511,jet:0xb512,ebow:0xb513,natural:32768,clean:65535} as const;
export type ExciterKind=keyof typeof exciterValues;
export type BowKind="strike"|"natural"|"clean";
export const bowKind=(v:number):BowKind=>v>49151?"clean":v>32767?"natural":"strike";
export const exciterNames:Record<ExciterKind,string>={
  strike:"Strike",pluck:"Pluck",felt:"Felt hammer",double:"Double strike",scrape:"Scrape",plectrum:"Plectrum",brush:"Brush",tremolo:"Tremolo",reed:"Reed",jet:"Jet",ebow:"E-bow",natural:"Natural bow",clean:"Clean bow"
};
export function exciterKind(value:number):ExciterKind{
  for(const kind of Object.keys(exciterValues) as ExciterKind[])if(exciterValues[kind]===value)return kind;
  return bowKind(value);
}
export interface SampleExciter {loop?:SampleLoop;enabled:boolean;gain:number;direct:number;name:string;frames:number[]}
export const defaultSample=():SampleExciter=>({enabled:false,gain:32768,direct:65535,loop:defaultSampleLoop(),name:"",frames:[]});
export function validateSample(value:unknown):SampleExciter{
 const s=value as SampleExciter;if(!s||typeof s.enabled!=="boolean"||!Number.isInteger(s.gain)||s.gain<0||s.gain>65535||typeof s.name!=="string"||!Array.isArray(s.frames)||s.frames.length>64000||s.frames.some(v=>!Number.isInteger(v)||v<-32768||v>32767)||s.enabled&&!s.frames.length)throw Error("Invalid sample exciter.");
 const direct=s.direct??65535;if(!Number.isInteger(direct)||direct<0||direct>65535)throw Error("Invalid sample attack mix.");
 const loop=s.loop??defaultSampleLoop();
 if(![0,1,2].includes(loop.mode)||![loop.start,loop.end,loop.crossfade].every(Number.isInteger)||loop.start<0||loop.end>s.frames.length||loop.crossfade<0||loop.crossfade>3200||loop.crossfade===1||(loop.mode===0?(loop.start!==0||loop.end!==0||loop.crossfade!==0):(loop.end-loop.start<160||loop.crossfade*2>loop.end-loop.start)))throw Error("Use a loop of at least 10 ms, with a crossfade up to half its length (maximum 200 ms).");
 return {enabled:s.enabled,gain:s.gain,direct,loop:{...loop},name:s.name.slice(0,80),frames:[...s.frames]};
}
/** Depths and values the player has switched off but not discarded, kept with
 * the sound: a bypassed modulation ("target:source", "fx:target:source") or a
 * muted layer ("p:parameter", "m:target:source"). The board is sent zero. */
export type BypassedRoutes=Record<string,number>;
export function validBypassed(value:unknown):BypassedRoutes|undefined{
  if(!value||typeof value!=='object'||Array.isArray(value))return undefined;
  const entries=Object.entries(value).filter(([key,depth])=>key.length<=24&&/^[a-z0-9:]+$/.test(key)&&typeof depth==='number'&&Number.isFinite(depth)&&depth!==0&&Number.isInteger(depth)&&wordRange(depth)>=0&&wordRange(depth)<rangeCount&&Math.abs(wordDepth(depth))<=65536).slice(0,512);
  return entries.length?Object.fromEntries(entries) as BypassedRoutes:undefined;
}
export interface PhysicalPreset { matrix?:number[]; bypassed?:BypassedRoutes; mono?:MonoConfig; controllerRoutes?:number[]; format: "hexboard.physical.v26"; modulation:ModulationSources; tiltRoutes: number[]; effects: FxRack; sample:SampleExciter; name: string; parameters: number[]; routes: number[]; velocityEngine: PhysicalVelocityEngine }
export const initialPreset: PhysicalPreset = {
  mono:{flags:0,glideMs:0},format: "hexboard.physical.v26", modulation:defaultModulation(), tiltRoutes: Array(66).fill(0), controllerRoutes:Array(66).fill(0), effects: defaultFx(), sample:defaultSample(), name: "Pressure Sweep", velocityEngine: 0,
  parameters: [56000, 9000, 36000, 30000, 24000, 12000, 14000, 43690, 0, 65535, 30000, 18000, 10000, 18000, 50000, 32768, 32768, 0, 32768, 22000, 16000],
  routes: [0, 0, 0, 0, 0, 0, 14000, 0, 0, 0, 0, -26000, 0, 0, 0, 0, 42000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -50000, 0, ...Array(12).fill(0), 0, -20000, 0, 0, 0, 0, ...Array(15).fill(0)]
};
export const factoryPhysicalPresets: PhysicalPreset[] = [initialPreset,
  { ...initialPreset, name: "Glass Pressure", parameters: [61000, 4000, 46000, 34000, 15000, 17000, 26000, 43690, 0, 65535, 30000, 18000, 49000, 18000, 45000, 45000, 32768, 0, 32768, 22000, 16000],
    routes: [0, 0, 0, 0, 0, 0, 10000, 0, 0, 0, 0, -22000, 0, 0, 0, 0, 22000, 0, 0, 30000, 0, 0, 0, 0, 0, 0, 0, 0, -50000, 0, ...Array(12).fill(0), 0, -16000, 0, 0, 0, 0, ...Array(15).fill(0)] },
  { ...initialPreset, name: "Wood Touch", parameters: [61000, 33000, 14000, 26000, 36000, 19000, 7000, 43690, 0, 65535, 30000, 18000, 10000, 18000, 44000, 24000, 32768, 0, 32768, 22000, 16000],
    routes: [0, -13000, 0, 0, 23000, 0, 11000, 0, 0, 0, 0, -22000, 0, 0, 0, 0, 16000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -50000, 0, ...Array(12).fill(0), 0, -14000, 0, 0, 0, 0, ...Array(15).fill(0)] },
  { ...initialPreset, name: "Pressure Bounce", parameters: [60000, 5000, 38000, 34000, 22000, 14000, 8000, 43690, 16384, 56000, 37000, 35000, 10000, 12000, 45000, 40000, 50000, 0, 32768, 22000, 16000], routes: initialPreset.routes.map((v, i) => i === 28 ? -65536 : i === 40 ? 35000 : i === 16 || i === 43 ? 0 : v) }
];
const marbleBase = factoryPhysicalPresets.find(p => p.name === "Pressure Bounce")!;
factoryPhysicalPresets.push({ ...marbleBase, name: "Falling Marbles",
  parameters: marbleBase.parameters.map((v,i) => ({ 8:65535, 9:38000, 10:46000, 11:38000, 2:52000, 12:44000, 13:8000, 16:57000, 17:26000, 18:32768, 19:30000 } as Record<number,number>)[i] ?? v),
  routes: marbleBase.routes.map((v,i) => i === 28 ? 0 : i === 40 ? 0 : i === 49 ? 8000 : i === 52 ? 16000 : v) });
// Material dominates the factory identity; velocity already shapes each impact.
for(const preset of factoryPhysicalPresets) {
  preset.parameters=preset.parameters.map((v,i)=>i===3?Math.round(v*.8):i===7?21845:v).concat([0,12000,30000]);
  preset.routes=preset.routes.map((v,i)=>i>=6 && i<9 ? 0 : i>=9 && i<12 ? Math.round(v*.8) : v).concat(Array(9).fill(0));
}
for(const material of [{name:"Rubber",h:3300,r:0},{name:"Wood",h:23000,r:9800},{name:"Glass",h:52000,r:49000},{name:"Steel",h:65535,r:46000}])
  factoryPhysicalPresets.push({...initialPreset,name:`Strike · ${material.name}`,
    parameters:initialPreset.parameters.map((v,i)=>i===2?material.h:i===12?material.r:i===1?9000:i===6?14000:v),routes:[...initialPreset.routes]});
factoryPhysicalPresets.push({...initialPreset,name:"Pressure Bow",velocityEngine:4,
  parameters:initialPreset.parameters.map((v,i)=>({1:4000,2:20000,3:63000,5:16000,6:8000,8:0,12:0,14:47000,15:40000,21:65535,22:7000,23:30000} as Record<number,number>)[i]??v),
  routes:initialPreset.routes.map((v,i)=>i===11||i===16||i===43?0:i===67?50000:i===69?8000:v)});
for(const preset of factoryPhysicalPresets) {
  preset.parameters.push(preset.parameters[2],preset.parameters[12],0,0,0,0,48000,0);
  preset.routes.push(...Array(24).fill(0));
}
for(const preset of factoryPhysicalPresets){preset.parameters.push(preset.sample.direct);preset.routes.push(0,0,0);}
const alienPiano=physicalPresetFromUnknown({...initialPreset,name:"Otherworldly Piano",parameters:initialPreset.parameters.map((v,i)=>({2:16000,3:63000,6:38000,12:18000,28:0,29:18000} as Record<number,number>)[i]??v),routes:initialPreset.routes.map((v,i)=>i===88?12000:v)});
factoryPhysicalPresets.push(alienPiano);
for(const spec of [{name:"Wooden Cabinet",body:[36000,51000,7000,30000],pin:0,wander:0},{name:"Glass Chamber",body:[43000,19000,27000,50000],pin:0,wander:0},{name:"Pinned Piano",body:[30000,48000,24000,30000],pin:40000,wander:0},{name:"Drifting Wire",body:[24000,40000,52000,39000],pin:13000,wander:43000}]){
 const preset=physicalPresetFromUnknown({...initialPreset,name:spec.name,parameters:initialPreset.parameters.map((v,i)=>i===29?spec.pin:i===28?spec.wander:i===30?26000:v)});
 preset.effects.values[4]=spec.body;factoryPhysicalPresets.push(preset);
}
export const materialChoices = [
  { name: "Nylon", stiffness: 1300, loss: 19000 }, { name: "Wood", stiffness: 6500, loss: 42000 },
  { name: "Wire", stiffness: 16000, loss: 5000 }, { name: "Glass", stiffness: 46000, loss: 3000 },
  { name: "Metal", stiffness: 61000, loss: 8000 },
  { name: "Light wire", stiffness: 57700, loss: 4000 },
  { name: "Chime", stiffness: 61500, loss: 4000 },
  { name: "Bell lattice", stiffness: 65100, loss: 4000 }
];
export const strikerChoices = [{name:"Rubber",hardness:3300,resonance:0},{name:"Wood",hardness:23000,resonance:9800},{name:"Plastic",hardness:36000,resonance:6500},{name:"Glass",hardness:52000,resonance:49000},{name:"Steel",hardness:65535,resonance:46000}];
export function physicalPresetFromUnknown(value: unknown): PhysicalPreset {
  if (!value || typeof value !== "object") throw Error("Invalid physical preset.");
  const p = value as Record<string, unknown>;
  const valid = (v: unknown, count: number, low: number, high: number): v is number[] =>
    Array.isArray(v) && v.length === count && v.every(n => Number.isInteger(n) && n >= low && n <= high);
  if (typeof p.name !== "string" || !p.name.trim() || p.name.length > 80) throw Error("Give the preset a name.");
  if (!["hexboard.physical.v26","hexboard.physical.v25","hexboard.physical.v24","hexboard.physical.v23"].includes(p.format as string))
    throw Error("This file is not a supported physical string preset. Use JSON v26.");
  // v23 carried the 40-word Pitch Spring: its Warble is now the spring's Bounce.
  let modulation=Array.isArray((p.modulation as ModulationSources|undefined)?.settings)&&p.format!=="hexboard.physical.v26"?{...(p.modulation as ModulationSources),settings:[...springUpgrade((p.modulation as ModulationSources).settings)]}:p.modulation;
  let effects=p.effects;
  // v23/v24 springs: Tilt becomes Rock, other sources Pressure, and Direction
  // (then Pressing/Easing) keeps its pitch side when Amount is negative. A v25
  // Shake (removed then) becomes Rock. Then the Pitch Spring itself becomes a
  // Mod Spring route onto Pitch, with its response in the rack.
  if(p.format!=="hexboard.physical.v26"&&Array.isArray((modulation as ModulationSources|undefined)?.settings)&&(modulation as ModulationSources).settings.length===42){
    const s=(modulation as ModulationSources).settings;springLegacyDirection(s,p.format==="hexboard.physical.v25");
    if(s.some(v=>!Number.isInteger(v)||v<0||v>65535)||![0,32768,65535].includes(s[41]))throw Error("Invalid envelope / LFO modulation.");
    const rack=validateFx(p.effects),upgraded=pitchSpringUpgrade(s,rack.values);
    modulation={...(modulation as ModulationSources),settings:upgraded.settings};effects={...rack,values:upgraded.values};
  }
  const discrete=[8,21,27,31];
  // Depth words: a depth, and a range where the source takes one.
  const validRoutes=(v:unknown,count:number,source:(i:number)=>number):v is number[]=>Array.isArray(v)&&v.length===count&&v.every((word,i)=>validWord(word,fromPhysical(source(i))));
  if (!validRoutes(p.tiltRoutes,66,i=>3+i%2) || discrete.some(id=>(p.tiltRoutes as number[]).slice(id*2,id*2+2).some(Boolean)))throw Error("Invalid tilt modulation routes.");
  if (!valid(p.parameters,33,0,65535) || !validRoutes(p.routes,99,i=>i%3) || discrete.some(id=>(p.routes as number[]).slice(id*3,id*3+3).some(Boolean)) || !(Number.isInteger(p.velocityEngine) && (p.velocityEngine as number) >= 0 && (p.velocityEngine as number) <= 4))
    throw Error("This file is not a supported physical string preset.");
  if(!Array.isArray((p.effects as FxRack)?.steps)||((p.effects as FxRack).values[2][3]>127||(p.effects as FxRack).values[0][2]>4))throw Error("Invalid volume step configuration.");
  if(p.controllerRoutes!==undefined&&(!validRoutes(p.controllerRoutes,66,i=>7+i%2)||[8,21,27,31].some(id=>(p.controllerRoutes as number[]).slice(id*2,id*2+2).some(Boolean))))throw Error("Invalid controller modulation routes.");
  const result:PhysicalPreset={mono:validateMono(p.mono),controllerRoutes:[...((p.controllerRoutes as number[]|undefined)??Array(66).fill(0))],format:"hexboard.physical.v26",sample:validateSample({...validateSample(p.sample),direct:p.parameters[32]}),modulation:validateModulation(modulation),tiltRoutes:[...(p.tiltRoutes as number[])],effects:validateFx(effects),name:p.name.trim(),parameters:[...p.parameters],routes:[...p.routes],velocityEngine:offeredVelocityEngine(p.velocityEngine)};
  const matrix=validateMatrix(p.matrix,fxSourceIds,fxTargetIds);if(matrix)result.matrix=matrix;
  const bypassed=validBypassed((p as {bypassed?:unknown}).bypassed);if(bypassed)result.bypassed=bypassed;
  return result;
}

/** What one of a sound's connections reads: levels are the two LFOs' delays and fades so far. */
export const physicalReading=(p:PhysicalPreset,id:number,source:number,value:number,levels:readonly number[]=[1,1])=>{
  const bank=lfoBank(fromPhysical(source));
  return readSource(value,fromPhysical(source),routeRange(p,id,source),bank<0?undefined:{unipolar:!!p.modulation.settings[bank?pitchWords.secondMod+14:14],level:levels[bank]},p.matrix?curveReader(p.matrix,routeCurve(p.matrix,cellOf(id,source))):undefined);
};
// Removing a route releases its matrix slots. A temporarily bypassed
// connection keeps them until the sound is baked for storage.
export function prunePhysicalMatrix(p:PhysicalPreset){
  const words=p.matrix;if(!words)return;
  const live=(cell:number)=>{
    if(!rackCell(cell)){
      const target=voiceTarget(cell),source=voiceSource(cell);
      return routeDepth(p,target,source)||p.bypassed?.[target+":"+source];
    }
    const i=rackIndex(cell),target=fxTargetIds[Math.floor(i/fxSourceCount)],source=fxSourceIds[i%fxSourceCount];
    return p.effects.routes?.[i]||p.bypassed?.["fx:"+target+":"+source];
  };
  let next=words;
  for(let i=0;i<96;i+=i<48?1:3){
    if(words[i]&&!live(i<48?words[i]&1023:words[i]-1)){
      if(next===words)next=[...words];
      next.fill(0,i,i+(i<48?1:3));
    }
  }
  return next;
}
export function effectiveParameters(p: PhysicalPreset, sources: number[], levels?: readonly number[]): number[] {
  const depth=(id:number,source:number)=>playingDepth(p,id,source)/65536*connectionScale(p.matrix,cellOf(id,source),sources);
  const moved=(id:number,source:number,rest=0)=>depth(id,source)*(physicalReading(p,id,source,sources[source]??rest,levels));
  return p.parameters.map((base,id)=>{
    // Volume scales the voice about unity; velocity, pressure, an envelope or a
    // pedal read from nothing up closes it instead of opening it. Performance
    // sources each multiply it, so a soft note keeps an envelope's shape.
    if(id===7){
      const gate=(source:number)=>routeRange(p,7,source)===Range.Bipolar?0:depth(7,source);
      const gain=[5,6,7,8,10,11,keySource].reduce((sum,source)=>sum+moved(7,source,source===8?1:0)-([5,8,10].includes(source)?gate(source):0),1);
      const factors=[0,1,2,3,4,springSource].reduce((product,source)=>depth(7,source)?product*Math.max(0,Math.min(2,1+moved(7,source)-(source<2?gate(source):0))):product,Math.max(0,Math.min(2,gain)));
      return Math.max(0,Math.min(1,base/65535*Math.min(2,factors)));
    }
    return Math.max(0,Math.min(1,base/65535+sources.reduce((sum,_,i)=>sum+moved(id,i),0)));
  });
}
export function encodeLogPitchHz(hz: number): number[] {
  if (!Number.isFinite(hz) || hz < 2 ** -16 || hz > 2 ** 16) throw Error("Pitch is outside the transport range.");
  const biased = Math.round(Math.log2(hz) * 2 ** 24) + 2 ** 31;
  return Array.from({ length: 5 }, (_, i) => Math.floor(biased / 2 ** (7 * (4 - i))) % 128);
}

// A pressed key bends the pitch up a little and springs back with some bounce.
factoryPhysicalPresets.push(physicalPresetFromUnknown({...initialPreset,name:'Elastic Pressure',modulation:{...defaultModulation(),settings:defaultModulation().settings.map((v,i)=>i===pitchWords.routes+9?40960:v)},effects:{...defaultFx(),values:defaultFx().values.map((row,i)=>i===13?[0,23200,16384,18000]:row)}}));

/** What Initialize patch loads, by name, in SkyBow and LunaWave. */
export const initPatchName='Init Patch';
// One plucked string in tune with nothing added: no second string, touch,
// contact, drive, body, effects or connections. Plucked nearer the end, hard
// notes stop getting louder.
factoryPhysicalPresets.push(physicalPresetFromUnknown({...initialPreset,name:initPatchName,
  parameters:initialPreset.parameters.map((v,i)=>({0:56000,1:9000,2:30000,3:24000,4:24000,5:9000,6:5000,7:16384,8:0,12:0,14:20000,15:26000,16:32768,21:exciterValues.pluck,26:0,28:0,29:0,30:20000,31:0} as Record<number,number>)[i]??v),
  routes:initialPreset.routes.map(()=>0)}));
