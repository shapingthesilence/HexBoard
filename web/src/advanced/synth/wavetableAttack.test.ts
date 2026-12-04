import {it,expect} from 'vitest';
import {createElement} from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import {preparePcmChannels} from './sampleEditing.ts';
import {SampleEditor} from './SampleEditor.tsx';import {defaultSample} from './schema.ts';
import {factoryAttackSamples,validateAttack,upgradeLegacyAttack,sampleChecksum,maxAttackWords,attackRate,attackDescriptor,AttackEncoding,attackRootHz,attackRootWord} from './wavetableAttack.ts';
import {P,initialWavetable,wavetablePreset,wavetableFromUnknown,optionValue,validWavetable,modulatable,wordCount,parameterCount} from './wavetableSchema.ts';
it('saves sample bytes with their checked identity and refuses missing or changed PCM',()=>{
 const attack=factoryAttackSamples[0],p=initialWavetable(),crc=sampleChecksum(attack.frames);
 p.parameters[P.AttackFrames]=attackDescriptor(attack);p.parameters[P.AttackCrcLow]=crc&65535;p.parameters[P.AttackCrcHigh]=crc>>>16;p.parameters[P.TransientShape]=optionValue(P.TransientShape,3);
 const sound=wavetablePreset('Grain',{...p,attack});expect(wavetableFromUnknown(JSON.parse(JSON.stringify(sound)))).toEqual(sound);
 expect(()=>wavetableFromUnknown({...sound,attack:undefined})).toThrow('attack');
 const altered={...attack,frames:[...attack.frames]};altered.frames[100]^=1;expect(()=>wavetableFromUnknown({...sound,attack:altered})).toThrow('attack');
 expect(parameterCount).toBe(102);expect(wordCount).toBe(170);for(const id of [P.AttackFrames,P.AttackCrcLow,P.AttackCrcHigh,P.AttackRoot,P.AttackPlayback])expect(modulatable(id)).toBe(false);
 expect(validWavetable(p)).toBe(true);p.parameters[P.AttackFrames]=4097;expect(validWavetable(p)).toBe(false);
});
it('bounds short samples, keeps contrasting deterministic textures and exact tuning roots',()=>{
 for(const sample of factoryAttackSamples){expect(validateAttack(sample)).toEqual(sample);expect(sample.frames.length).toBeLessThanOrEqual(maxAttackWords);expect(sample.frames[0]).toBe(0);expect(sample.frames.at(-1)).toBe(0);}
 expect(new Set(factoryAttackSamples.map(s=>sampleChecksum(s.frames))).size).toBe(9);
 expect(()=>validateAttack({name:'long',frames:Array(4097).fill(0)})).toThrow();expect(()=>validateAttack({name:'bad',frames:Array(100).fill(40000)})).toThrow();
 expect(attackRootHz(attackRootWord(220))).toBeCloseTo(220,1);
});
it('reuses the import editor with short one-shot controls and preserves the string editor',()=>{
 const props={sample:defaultSample(),onApply:async()=>{},onPreview:async()=>{},onClose:()=>{}};
 const attack=renderToStaticMarkup(createElement(SampleEditor,{...props,options:{maxWords:maxAttackWords,rate:attackRate,stereo:true,looping:false,title:'Wavetable attack',previewLabel:'Preview in synth'}}));
 expect(attack).toContain('256');expect(attack).toContain('Wavetable attack');expect(attack).toContain('Preview in synth');expect(attack).not.toContain('Sustain loop');
 const physical=renderToStaticMarkup(createElement(SampleEditor,props));expect(physical).toContain('up to 4 seconds');expect(physical).toContain('Sustain loop');expect(physical).toContain('Preview in string');
});

it('keeps a common stereo gain and round-trips the maximum clip as interleaved PCM',()=>{
 const left=Float32Array.from({length:4096},(_,i)=>i%2?.8:-.8);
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
 expect(html).toContain('Stereo · 32 kHz · up to 128 ms');
});

it('upgrades an existing mono clip at its original duration and sample levels',()=>{
 const frames=Array.from({length:4096},(_,i)=>i%2?12000:-12000);
 const attack=upgradeLegacyAttack({name:'Legacy',frames});
 expect(attack.encoding).toBe(AttackEncoding.Mono32);
 expect(attack.frames).toHaveLength(maxAttackWords);
 expect(attack.frames.filter((_,i)=>!(i&1))).toEqual(frames);
 expect(attack.frames.slice(0,4)).toEqual([-12000,0,12000,0]);
 expect(upgradeLegacyAttack(attack)).toBe(attack);
});
