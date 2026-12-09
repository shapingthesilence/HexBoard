import {describe,it,expect} from 'vitest';
import {attachVoiceBudget,validVoiceBudget,presetFingerprint,type VoiceBudgetState} from './voiceBudget.ts';
import {initialPreset,physicalPresetFromUnknown} from './schema.ts';
const result:VoiceBudgetState={phase:3,voices:8,candidate:8,ceiling:8,engine:2,qualified:true,reason:1,signature:0xfedcba98,peakUs:2700,revision:4};
const physical=()=>physicalPresetFromUnknown(initialPreset);
describe('preset voice budget',()=>{
 it('saves a qualification with the preset and preserves it through JSON',()=>{const p=attachVoiceBudget(physical(),result);const restored=physicalPresetFromUnknown(JSON.parse(JSON.stringify(p)));expect(restored.voiceBudget).toEqual(p.voiceBudget);expect(validVoiceBudget(p,p.voiceBudget)?.voices).toBe(8);});
 it('invalidates after every kind of authoring edit',()=>{const p=attachVoiceBudget(physical(),result);for(const change of [(v:typeof p)=>v.name+=' edit',(v:typeof p)=>v.parameters[1]++,(v:typeof p)=>v.effects.order=[4],(v:typeof p)=>v.effects.values[0][0]++,(v:typeof p)=>v.velocityEngine=1]){const edited=structuredClone(p);change(edited);expect(validVoiceBudget(edited,edited.voiceBudget)).toBeUndefined();expect(physicalPresetFromUnknown(edited).voiceBudget).toBeUndefined();}});
 it('supports physical presets and invalidates sample edits',()=>{const p=attachVoiceBudget(physicalPresetFromUnknown(initialPreset),{...result,engine:2,voices:8,ceiling:8});expect(physicalPresetFromUnknown(JSON.parse(JSON.stringify(p))).voiceBudget?.voices).toBe(8);p.sample.gain++;expect(physicalPresetFromUnknown(p).voiceBudget).toBeUndefined();});
 it('rejects stale firmware, impossible counts and over-budget results',()=>{const p=attachVoiceBudget(physical(),result);for(const changes of [{revision:2},{voices:10},{peakUs:2874},{signature:-1},{fingerprint:'bad'}])expect(validVoiceBudget(p,{...p.voiceBudget,...changes})).toBeUndefined();expect(()=>attachVoiceBudget(physical(),{...result,qualified:false})).toThrow(/baseline/);});
 it('fingerprints ignore property ordering and the certificate itself',()=>{expect(presetFingerprint({b:2,a:1})).toBe(presetFingerprint({a:1,b:2,voiceBudget:{voices:9}}));});
});
