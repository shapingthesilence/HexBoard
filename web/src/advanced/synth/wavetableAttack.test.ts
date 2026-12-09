import {it,expect} from 'vitest';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {preparePcmChannels} from './sampleEditing.ts';
import {SampleEditor} from './SampleEditor.tsx';import {defaultSample} from './schema.ts';
import {factoryAttackSamples,validateAttack,upgradeLegacyAttack,sampleChecksum,maxAttackWords,attackRate,attackDescriptor,AttackEncoding,attackRootHz,attackPitchCents,attackPitchWord,attackPitchCentre} from './wavetableAttack.ts';
import {attackPlaybackRatio,builtInAttack} from './attackAudition.ts';
import {P,initialWavetable,wavetablePreset,wavetableFromUnknown,optionValue,validWavetable,modulatable,wordCount,parameterCount} from './wavetableSchema.ts';
it('saves sample bytes with their checked identity and refuses missing or changed PCM',()=>{
 const attack=factoryAttackSamples[0],p=initialWavetable(),crc=sampleChecksum(attack.frames);
 p.parameters[P.AttackFrames]=attackDescriptor(attack);p.parameters[P.AttackCrcLow]=crc&65535;p.parameters[P.AttackCrcHigh]=crc>>>16;p.parameters[P.TransientShape]=optionValue(P.TransientShape,3);
 const sound=wavetablePreset('Grain',{...p,attack});expect(wavetableFromUnknown(JSON.parse(JSON.stringify(sound)))).toEqual(sound);
 expect(()=>wavetableFromUnknown({...sound,attack:undefined})).toThrow('attack');
 const altered={...attack,frames:[...attack.frames]};altered.frames[100]^=1;expect(()=>wavetableFromUnknown({...sound,attack:altered})).toThrow('attack');
 expect(parameterCount).toBe(158);expect(wordCount).toBe(358);for(const id of [P.AttackFrames,P.AttackCrcLow,P.AttackCrcHigh,P.AttackPitch,P.AttackPlayback,P.AttackStart,P.AttackLength,P.AttackFadeIn,P.AttackFadeOut,P.AttackReverse])expect(modulatable(id)).toBe(false);
 expect(validWavetable(p)).toBe(true);p.parameters[P.AttackFrames]=4097;expect(validWavetable(p)).toBe(false);
});
it('stores the attack pitch as an offset from middle C and converts stored roots',()=>{
 // Three octaves either way around the centre; whole semitones survive the round trip.
 expect(attackPitchCents(attackPitchCentre)).toBe(0);expect(attackPitchCents(0)).toBe(-3600);expect(attackPitchCents(65535)).toBe(3600);
 for(const cents of [-3600,-1200,-700,0,100,1200,3600])expect(attackPitchCents(attackPitchWord(cents))).toBeCloseTo(cents,0);
 // Fixed pitch plays the recording as it is, moved only by Pitch. Follow note tracks from middle C.
 expect(attackPlaybackRatio(attackPitchCentre,false,3,440)).toBe(1);expect(attackPlaybackRatio(attackPitchWord(1200),false,3,440)).toBeCloseTo(2,3);
 expect(attackPlaybackRatio(attackPitchCentre,true,3,attackRootHz)).toBeCloseTo(1,6);expect(attackPlaybackRatio(attackPitchCentre,true,3,2*attackRootHz)).toBeCloseTo(2,6);
 // The built-in attacks follow from their own pitch (220 Hz click, 900 Hz pop).
 expect(attackPlaybackRatio(attackPitchCentre,true,0,220)).toBeCloseTo(1,6);expect(attackPlaybackRatio(attackPitchCentre,true,1,900)).toBeCloseTo(1,6);
 // v11 stored a root in Hz for Follow note: the default 220 Hz root of a custom
 // sample becomes +300 cents from middle C, a built-in at its own pitch stays
 // unshifted, and a Fixed attack ignores the old root.
 const stored=(shape:number,follow:boolean,root:number)=>{const p=initialWavetable();p.parameters[P.TransientShape]=optionValue(P.TransientShape,shape);p.parameters[P.AttackPlayback]=optionValue(P.AttackPlayback,+follow);p.parameters[P.AttackPitch]=root;
  return attackPitchCents(wavetableFromUnknown({...JSON.parse(JSON.stringify(wavetablePreset('Old',p))),format:'hexboard.wavetable.v11',parameters:p.parameters.slice(0,102)}).parameters[P.AttackPitch]);};
 expect(stored(0,true,34125)).toBeCloseTo(0,0);expect(stored(1,true,54172)).toBeCloseTo(0,0);expect(stored(1,true,34125)).toBeCloseTo(1200*Math.log2(900/220),0);
 expect(stored(0,false,54172)).toBe(0);
 const attack=factoryAttackSamples[0],p=initialWavetable(),crc=sampleChecksum(attack.frames);
 p.parameters[P.AttackFrames]=attackDescriptor(attack);p.parameters[P.AttackCrcLow]=crc&65535;p.parameters[P.AttackCrcHigh]=crc>>>16;p.parameters[P.TransientShape]=optionValue(P.TransientShape,3);p.parameters[P.AttackPlayback]=optionValue(P.AttackPlayback,1);p.parameters[P.AttackPitch]=34125;
 const old={...JSON.parse(JSON.stringify(wavetablePreset('Old',{...p,attack}))),format:'hexboard.wavetable.v11',parameters:p.parameters.slice(0,102)};
 expect(attackPitchCents(wavetableFromUnknown(old).parameters[P.AttackPitch])).toBeCloseTo(1200*Math.log2(attackRootHz/220),0);
 // A current sound is left alone.
 expect(wavetableFromUnknown(JSON.parse(JSON.stringify(wavetablePreset('New',{...p,attack})))).parameters[P.AttackPitch]).toBe(34125);
});
it('generates the built-in attacks for the browser audition as the board does',()=>{
 const click=builtInAttack(0),pop=builtInAttack(1),puff=builtInAttack(2);
 expect([click.length,pop.length,puff.length]).toEqual([1824,704,1792]);
 for(const pcm of [click,pop,puff]){expect(pcm.every(Number.isFinite)).toBe(true);expect(Math.max(...pcm.map(Math.abs))).toBeGreaterThan(.1);expect(Math.max(...pcm.map(Math.abs))).toBeLessThanOrEqual(1);}
 // The pop is a 900 Hz sine: about 49 samples per cycle at 44.1 kHz, so it crosses zero near sample 24.
 expect(pop[0]).toBe(0);expect(pop[12]).toBeGreaterThan(.5);expect(Math.abs(pop[24])).toBeLessThan(.08);
 // The puff ends silent after 40 ms.
 expect(puff[1791]).toBe(0);
});
it('bounds the default attack layers: stereo while they fit, mono when longer',()=>{
 for(const sample of factoryAttackSamples){expect(validateAttack(sample)).toEqual(sample);expect(sample.frames.length).toBeLessThanOrEqual(maxAttackWords);expect(sample.frames.at(-1)).toBe(0);}
 expect(new Set(factoryAttackSamples.map(s=>sampleChecksum(s.frames))).size).toBe(20);
 expect(factoryAttackSamples.filter(s=>s.encoding===AttackEncoding.Stereo32).map(s=>s.name)).toEqual(['Bell','Bread stereo','Crush Gtr stereo','Mercury Leak','Micro Pipe','Micro Plastic','WNoise Pluck','Wood','Xylo stereo','Zap']);
 // A layer the default sounds play in stereo also has its first 128 ms in stereo.
 expect(factoryAttackSamples.filter(s=>s.name.endsWith(' stereo')).every(s=>s.frames.length===8192)).toBe(true);
 expect(factoryAttackSamples.filter(s=>s.encoding!==AttackEncoding.Stereo32).every(s=>s.encoding===AttackEncoding.Mono32&&s.frames.length===8000)).toBe(true);
 expect(()=>validateAttack({name:'long',frames:Array(4097).fill(0)})).toThrow();expect(()=>validateAttack({name:'bad',frames:Array(100).fill(40000)})).toThrow();
});
it('reuses the import editor with short one-shot controls and preserves the string editor',()=>{
 const props={sample:defaultSample(),onApply:async()=>{},onPreview:async()=>{},onClose:()=>{}};
 const attack=renderToStaticMarkup(createElement(SampleEditor,{...props,options:{maxWords:maxAttackWords,rate:attackRate,stereo:true,looping:false,title:'Wavetable attack',previewLabel:'Preview in synth'}}));
 expect(attack).toContain('256');expect(attack).toContain('Wavetable attack');expect(attack).toContain('Preview in synth');expect(attack).not.toContain('Sustain loop');
 const physical=renderToStaticMarkup(createElement(SampleEditor,props));expect(physical).toContain('up to 4 seconds');expect(physical).toContain('Sustain loop');expect(physical).toContain('Preview in string');
});

it('keeps a common stereo gain and round-trips the maximum clip as interleaved PCM',()=>{
 const left=Float32Array.from({length:maxAttackWords/2},(_,i)=>i%2?.8:-.8);
 const right=Float32Array.from(left,x=>x/4);
 const frames=preparePcmChannels([left,right],attackRate,true,0,0);
 expect(frames).toHaveLength(maxAttackWords);
 expect(frames[1]/frames[0]).toBeCloseTo(.25,3);
 const attack={name:'Stereo',frames,encoding:AttackEncoding.Stereo32};
 const patch=initialWavetable(),crc=sampleChecksum(frames);
 patch.parameters[P.AttackFrames]=attackDescriptor(attack);
 patch.parameters[P.AttackCrcLow]=crc&65535;patch.parameters[P.AttackCrcHigh]=crc>>>16;
 patch.parameters[P.TransientShape]=optionValue(P.TransientShape,3);
 const sound=wavetablePreset('Stereo',{...patch,attack});
 expect(wavetableFromUnknown(JSON.parse(JSON.stringify(sound)))).toEqual(sound);
 expect(()=>validateAttack({...attack,frames:frames.slice(1)})).toThrow();
 expect(()=>validateAttack({...attack,frames:[...frames,0,0]})).toThrow();
 expect(()=>wavetableFromUnknown({...sound,attack:{...attack,encoding:AttackEncoding.Mono32}})).toThrow('does not match');
 const props={sample:{...defaultSample(),frames,channels:2 as const,rate:attackRate},onApply:async()=>{},onPreview:async()=>{},onClose:()=>{}};
 const html=renderToStaticMarkup(createElement(SampleEditor,{...props,options:{maxWords:maxAttackWords,rate:attackRate,stereo:true,looping:false}}));
 expect(html).toContain('Stereo · 32 kHz · up to 256 ms');
});

it('upgrades an existing mono clip at its original duration and sample levels',()=>{
 const frames=Array.from({length:4096},(_,i)=>i%2?12000:-12000);
 const attack=upgradeLegacyAttack({name:'Legacy',frames});
 expect(attack.encoding).toBe(AttackEncoding.Mono32);
 expect(attack.frames).toHaveLength(2*frames.length);
 expect(attack.frames.filter((_,i)=>!(i&1))).toEqual(frames);
 expect(attack.frames.slice(0,4)).toEqual([-12000,0,12000,0]);
 expect(upgradeLegacyAttack(attack)).toBe(attack);
});

it('plays the chosen part of an attack as the board does: start, length, fades and direction', async () => {
 const {attackRegion, shapedAttack} = await import('./attackAudition.ts');
 // The same cases as Advanced's wavetable_pitch test.
 expect(attackRegion(0, 65535, 8000)).toEqual({start: 0, frames: 8000});
 expect(attackRegion(32768, 16384, 8000)).toEqual({start: 4000, frames: 2000});
 expect(attackRegion(32768, 65535, 8000)).toEqual({start: 4000, frames: 4000});
 expect(attackRegion(65535, 0, 8000)).toEqual({start: 7998, frames: 2});
 const ramp = Float32Array.from({length: 101}, (_, i) => i / 100);
 const forward = shapedAttack([ramp], {start: 0, length: 65535, fadeIn: 0, fadeOut: 0, reverse: false})[0];
 expect(Array.from(forward)).toEqual(Array.from(ramp));
 const backward = shapedAttack([ramp], {start: 0, length: 65535, fadeIn: 0, fadeOut: 0, reverse: true})[0];
 expect(backward[0]).toBeCloseTo(1);expect(backward[100]).toBeCloseTo(0);
 // Fades are eighths of a frame: 50 frames in, 25 out, and the baked clip's shape.
 const faded = shapedAttack([Float32Array.from({length: 101}, () => 1)], {start: 0, length: 65535, fadeIn: 400, fadeOut: 200, reverse: false})[0];
 expect(faded[0]).toBe(0);expect(faded[25]).toBeCloseTo(.5);expect(faded[60]).toBe(1);expect(faded[100]).toBe(0);expect(faded[90]).toBeCloseTo(.4);
 // Gain: signed 1/1024 dB, so -6.02 dB halves it.
 const quiet = shapedAttack([Float32Array.from({length: 4}, () => 1)], {start: 0, length: 65535, fadeIn: 0, fadeOut: 0, reverse: false, gain: (-Math.round(6.0206*1024)) & 0xffff})[0];
 expect(quiet[1]).toBeCloseTo(.5, 3);
});
