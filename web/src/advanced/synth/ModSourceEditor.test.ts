import {describe,it,expect} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ModSourceEditor,envelopePoints,lfoRandomStep,lfoWave,lfoPicturePath,lfoPictureCaption,lfoStart} from './ModSourceEditor.tsx';
import {modulationRouteCount,defaultModulation,validateModulation,physicalPresetFromUnknown,initialPreset,effectiveParameters} from './schema.ts';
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
    expect(modulationRouteCount(m.routes,0)).toBe(5);expect(validateModulation(m)).toEqual(m);
  });
  it('draws one LFO cycle, from the phase setting, and says how long it lasts',()=>{
    const ys=(path:string)=>path.split(' ').map(point=>Number(point.split(',')[1]));
    // A sine crosses its centre line twice in one cycle (start, middle) and ends where it began.
    const sine=ys(lfoPicturePath(0,0,false));expect(sine[0]).toBeCloseTo(50);expect(sine[40]).toBeCloseTo(14);expect(sine[80]).toBeCloseTo(50);expect(sine[120]).toBeCloseTo(86);expect(sine[160]).toBeCloseTo(50);
    expect(ys(lfoPicturePath(0,.25,false))[0]).toBeCloseTo(14);
    // Unipolar keeps the same swing above the baseline, and starts on it.
    const up=ys(lfoPicturePath(0,0,true));expect(Math.max(...up)).toBeCloseTo(86);expect(Math.min(...up)).toBeCloseTo(14);expect(up[0]).toBeCloseTo(86);expect(up[80]).toBeCloseTo(14);
    // Every shape starts at the knob's own setting: the centre line when
    // bipolar (rising where the shape can), the baseline when unipolar. A
    // square starts high when bipolar, and a falling ramp at its top.
    for(const shape of [0,1,2,3])expect(ys(lfoPicturePath(shape,0,false))[0]).toBeCloseTo(50);
    for(const shape of [0,1,2])expect(ys(lfoPicturePath(shape,0,false))[10]).toBeLessThan(50);
    expect(ys(lfoPicturePath(3,0,false))[10]).toBeGreaterThan(50);expect(ys(lfoPicturePath(4,0,false))[0]).toBeCloseTo(14);
    for(const shape of [0,1,2,4])expect(ys(lfoPicturePath(shape,0,true))[0]).toBeCloseTo(86);
    expect(ys(lfoPicturePath(3,0,true))[0]).toBeCloseTo(14);expect(ys(lfoPicturePath(4,0,true))[100]).toBeCloseTo(14);
    expect([lfoStart(0,true),lfoStart(1,false),lfoStart(2,false),lfoStart(4,true),lfoStart(5,true)]).toEqual([.75,.25,.5,.5,0]);
    // Smoothing shows in the picture: random steps become one continuous glide from rest through each value, and a square loses its corners.
    const steps=ys(lfoPicturePath(5,0,false,0,4)),glides=ys(lfoPicturePath(5,0,false,0,4,1));
    expect(new Set(steps.slice(0,160)).size).toBe(8);expect(new Set(glides).size).toBeGreaterThan(80);expect(glides[0]).toBeCloseTo(50);
    const square=ys(lfoPicturePath(4,0,true,.05,1));expect(square[0]).toBeCloseTo(86);expect(square[81]).toBeGreaterThan(square[90]);expect(square[160]).toBeLessThan(40);
    expect(new Set(ys(lfoPicturePath(5,0,false)).slice(0,160)).size).toBe(8);
    expect(lfoPictureCaption(0,.5)).toBe('One cycle · 2.00 s');expect(lfoPictureCaption(1,4)).toBe('One cycle · 250 ms');expect(lfoPictureCaption(5,2)).toBe('8 random values · a new one every 500 ms');
  });
  it('draws Random as random, not as a sampled sine',()=>{
    const v=Array.from({length:4096},(_,i)=>lfoRandomStep(i)),mean=v.reduce((a,b)=>a+b)/v.length;
    expect(Math.min(...v)).toBeGreaterThanOrEqual(-1);expect(Math.max(...v)).toBeLessThanOrEqual(1);expect(Math.abs(mean)).toBeLessThan(.05);
    // Each tenth of the range is drawn about as often, and no period repeats itself.
    const bins=Array(10).fill(0);for(const x of v)++bins[Math.min(9,Math.floor((x+1)*5))];for(const n of bins){expect(n).toBeGreaterThan(330);expect(n).toBeLessThan(490);}
    const power=v.reduce((a,b)=>a+b*b,0)/v.length;
    for(let lag=1;lag<=40;++lag)expect(Math.abs(v.slice(lag).reduce((a,b,i)=>a+b*v[i],0)/(v.length-lag)/power)).toBeLessThan(.1);
  });
  it('says what the previews cannot show',()=>{
    const render=(shape:number)=>{const settings=[...defaultModulation().settings];settings[9]=shape*13107;return renderToStaticMarkup(createElement(ModSourceEditor,{source:6,settings,onChange:()=>{},onClose:()=>{},onAssign:()=>{},disabled:false,renderControl:(_id:number,label:string)=>createElement('span',{},label)}));};
    expect(render(0)).toContain('line up exactly with the sound');expect(render(5)).toContain('picks its own random values');
  });
  it('offers compact graphical source editors with every control in view',()=>{
    const props={settings:defaultModulation().settings,onChange:()=>{},onClose:()=>{},onAssign:()=>{},disabled:false,renderControl:(_id:number,label:string)=>createElement('span',{},label)};
    const env=renderToStaticMarkup(createElement(ModSourceEditor,{...props,source:5}));expect(env).toContain('Envelope editor');for(const label of ['Attack','Decay','Sustain','Release','Delay','Hold','Loop attack / decay while held','Envelope attack curve','Envelope decay curve','Envelope release curve','Swell','Assign to controls'])expect(env).toContain(label);expect(env).not.toContain('<details');
    const lfo=renderToStaticMarkup(createElement(ModSourceEditor,{...props,source:6}));for(const label of ['LFO editor','Sine','Random','Restart each note','Free running','Delay','Fade in','Smoothing','Bipolar','Unipolar','One cycle'])expect(lfo).toContain(label);expect(lfo).not.toContain('<details');expect(lfo).not.toContain('Positive only');
    // A tilt source offers its polarity; the unipolar direction appears once unipolar is chosen.
    const tilt=(mode:number)=>renderToStaticMarkup(createElement(ModSourceEditor,{...props,source:3,tilt:{mode,onChange:()=>{}}}));
    for(const label of ['Tilt polarity','Bipolar','Unipolar'])expect(tilt(0)).toContain(label);expect(tilt(0)).not.toContain('Unipolar tilt direction');
    for(const label of ['Unipolar tilt direction','Either way','Positive tilt only','Negative tilt only','0 to +1'])expect(tilt(2)).toContain(label);
    expect(renderToStaticMarkup(createElement(ModSourceEditor,{...props,source:3}))).not.toContain('Tilt polarity');
    const points=envelopePoints(props.settings);expect(points[0]).toEqual([10,86]);expect(points[6][0]).toBeCloseTo(290);expect(lfoWave(0,.25)).toBe(1);expect(lfoWave(4,.75)).toBe(-1);
  });
});
