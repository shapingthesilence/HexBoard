import {describe,it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ModSourceEditor,envelopePoints,lfoWave,lfoPicturePath,lfoPictureCaption} from './ModSourceEditor.tsx';
import {modulationRouteCount,canAssignModulation,defaultModulation,validateModulation,physicalPresetFromUnknown,initialPreset,effectiveParameters} from './schema.ts';
import {decodeModulation} from './client.ts';
import {encodeU21} from '../../protocol/index.ts';
describe('Editable envelope and LFO sources',()=>{
  it('validates discrete source settings and signed wire routes',()=>{
    for(const id of [7,9,10,14]){const m=defaultModulation();m.settings[id]=1;expect(()=>validateModulation(m)).toThrow();}
    const m=defaultModulation();m.routes[16]=1;expect(()=>validateModulation(m)).toThrow();m.routes[16]=0;m.routes[14]=65536;expect(validateModulation(m)).toEqual(m);
    const packet=[17,...m.settings.flatMap(encodeU21),...m.routes.flatMap(v=>encodeU21(v+65536))];expect(decodeModulation(packet)).toEqual(m);expect(()=>decodeModulation(packet.slice(1))).toThrow();
  });
  it('persists both routes independently and evaluates envelope/LFO destination previews',()=>{
    const modulation=defaultModulation();modulation.routes[10]=32000;modulation.routes[11]=-16000;
    const p=physicalPresetFromUnknown({...initialPreset,modulation});expect(p.modulation).toEqual(modulation);
    expect(effectiveParameters(p,[0,0,0,0,0,1,-1])[5]).toBeCloseTo(initialPreset.parameters[5]/65535+48000/65536);
  });
  it('shares generated capacity instead of imposing four routes per source',()=>{
    const m=defaultModulation();for(const id of [0,1,5,7,14])m.routes[id*2]=1000;
    expect(modulationRouteCount(m.routes,0)).toBe(5);expect(canAssignModulation(m.routes,16,0)).toBe(true);expect(validateModulation(m)).toEqual(m);
  });
  it('draws one LFO cycle, from the phase setting, and says how long it lasts',()=>{
    const ys=(path:string)=>path.split(' ').map(point=>Number(point.split(',')[1]));
    // A sine crosses its centre line twice in one cycle (start, middle) and ends where it began.
    const sine=ys(lfoPicturePath(0,0,false));expect(sine[0]).toBeCloseTo(50);expect(sine[40]).toBeCloseTo(14);expect(sine[80]).toBeCloseTo(50);expect(sine[120]).toBeCloseTo(86);expect(sine[160]).toBeCloseTo(50);
    expect(ys(lfoPicturePath(0,.25,false))[0]).toBeCloseTo(14);
    // Unipolar keeps the same swing above the baseline.
    const up=ys(lfoPicturePath(0,0,true));expect(Math.max(...up)).toBeCloseTo(86);expect(Math.min(...up)).toBeCloseTo(14);
    expect(new Set(ys(lfoPicturePath(5,0,false)).slice(0,160)).size).toBe(8);
    expect(lfoPictureCaption(0,.5)).toBe('One cycle · 2.00 s');expect(lfoPictureCaption(1,4)).toBe('One cycle · 250 ms');expect(lfoPictureCaption(5,2)).toBe('8 random values · a new one every 500 ms');
  });
  it('offers compact graphical source editors with every control in view',()=>{
    const props={settings:defaultModulation().settings,onChange:()=>{},onClose:()=>{},onAssign:()=>{},disabled:false,renderControl:(_id:number,label:string)=>createElement('span',{},label)};
    const env=renderToStaticMarkup(createElement(ModSourceEditor,{...props,source:5}));expect(env).toContain('Envelope editor');for(const label of ['Attack','Decay','Sustain','Release','Delay','Hold','Loop attack / decay while held','Envelope attack curve','Envelope decay curve','Envelope release curve','Swell','Assign to controls'])expect(env).toContain(label);expect(env).not.toContain('<details');
    const lfo=renderToStaticMarkup(createElement(ModSourceEditor,{...props,source:6}));for(const label of ['LFO editor','Sine','Random','Restart each note','Free running','Delay','Fade in','Smoothing','Bipolar','Unipolar','One cycle'])expect(lfo).toContain(label);expect(lfo).not.toContain('<details');expect(lfo).not.toContain('Positive only');
    const points=envelopePoints(props.settings);expect(points[0]).toEqual([10,86]);expect(points[6][0]).toBeCloseTo(290);expect(lfoWave(0,.25)).toBe(1);expect(lfoWave(4,.75)).toBe(-1);
  });
});
