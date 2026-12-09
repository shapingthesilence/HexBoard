import {describe,expect,it} from 'vitest';
import {bypassStore,withBypassed} from './modulationGestures.tsx';
import {validBypassed} from './schema.ts';
import {storedPreset} from './presetLibrary.ts';
import {sameWavetable,wavetableFromUnknown} from './wavetableSchema.ts';
import {factoryWavetablePresets} from './assets/factorySounds.ts';

describe('bypassed modulation kept with the sound',()=>{
  it('stores, moves and clears a depth through the preset',()=>{
    let preset={...factoryWavetablePresets[0]};
    const edit=()=>({routes:preset.bypassed,update:(change:(old:Record<string,number>)=>Record<string,number>)=>{preset=withBypassed(preset,change);}});
    bypassStore(edit()).set(15,6,-20000);
    expect(bypassStore(edit()).depth(15,6)).toBe(-20000);
    bypassStore(edit()).move(15,6,8);
    expect(preset.bypassed).toEqual({'15:8':-20000});
    bypassStore(edit(),'fx:').set(36,7,12000);
    expect(preset.bypassed).toEqual({'15:8':-20000,'fx:36:7':12000});
    bypassStore(edit()).set(15,8,0);bypassStore(edit(),'fx:').set(36,7,0);
    expect(preset.bypassed).toBeUndefined();
  });
  it('survives a rename, a draft and the library, and counts as a change',()=>{
    const base=factoryWavetablePresets[0],kept={...base,name:'Renamed',bypassed:{'15:6':9000,'p:12':40000}};
    expect(wavetableFromUnknown(JSON.parse(JSON.stringify(kept))).bypassed).toEqual(kept.bypassed);
    expect((storedPreset(JSON.parse(JSON.stringify(kept))) as typeof kept).bypassed).toEqual(kept.bypassed);
    expect(sameWavetable(kept,{...kept,bypassed:undefined})).toBe(false);
    expect(wavetableFromUnknown(JSON.parse(JSON.stringify(base))).bypassed).toBeUndefined();
  });
  it('drops entries that are not depths',()=>{
    expect(validBypassed({'15:6':1,'bad key':5,'1:2':'x','3:4':0,'5:6':70000})).toEqual({'15:6':1});
    expect(validBypassed([1,2])).toBeUndefined();expect(validBypassed(undefined)).toBeUndefined();
  });
});
