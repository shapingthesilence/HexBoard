import {P, option, optionValue, filterNames, filterHasAmount, filterGain, defaultFilterGain} from './wavetableSchema.ts';
import {describe,it,expect} from 'vitest';import {renderToStaticMarkup} from 'react-dom/server';import {defaultFx} from './schema.ts';import {filterResponse,FilterResponse} from './FilterResponse.tsx';import {FxRackEditor} from './FxRackEditor.tsx';
describe('filter response display',()=>{
 it('shows the actual filter shape, resonance and dry/wet response',()=>{const cutoff=Math.log2(1000/20)/9.813781;expect(filterResponse(cutoff,0,1,0,100)).toBeGreaterThan(filterResponse(cutoff,0,1,0,10000)*100);expect(filterResponse(cutoff,0,1,2,10000)).toBeGreaterThan(filterResponse(cutoff,0,1,2,100)*100);expect(filterResponse(cutoff,1,1,0,1000)).toBeCloseTo(8);expect(filterResponse(cutoff,1,0,0,1000)).toBe(1);});
 it('recalls the original selector words and plots the four voice colors',()=>{
   // Low-pass and high-pass keep the ends of the selector; the eight choices sit evenly between.
   expect([0,65535].map(v=>option(P.FilterMode,v))).toEqual([0,2]);expect(filterNames.length).toBe(8);
   filterNames.forEach((_,i)=>expect(option(P.FilterMode,optionValue(P.FilterMode,i))).toBe(i));
   const c=Math.log2(1000/20)/9.813781;
   expect(filterResponse(c,.5,1,3,1000)).toBeCloseTo(0);
   // The bell and the shelves are flat at unity and take their amount as a gain.
   for(const mode of [4,6,7])for(const hz of [100,1000,10000])expect(filterResponse(c,.5,1,mode,hz)).toBeCloseTo(1);
   expect(filterResponse(c,.5,1,4,1000,3)).toBeCloseTo(3);expect(filterResponse(c,.5,1,4,1000,.25)).toBeCloseTo(.25);
   // Q 0.5, where the resonance knob started before it reached down to 0.3.
   const half=10196/65535;
   expect(filterResponse(c,half,1,6,16000,4)).toBeGreaterThan(3.8);expect(filterResponse(c,half,1,6,40,4)).toBeCloseTo(1,1);
   expect(filterResponse(c,half,1,7,40,.25)).toBeLessThan(.27);expect(filterResponse(c,half,1,7,16000,.25)).toBeCloseTo(1,1);
   expect(filterHasAmount(4)&&filterHasAmount(6)&&filterHasAmount(7)&&!filterHasAmount(0)&&!filterHasAmount(5)).toBe(true);
   expect(filterGain(defaultFilterGain)).toBeCloseTo(3,2);expect(filterGain(32768)).toBeCloseTo(1,3);expect(filterGain(0)).toBeCloseTo(.25);
   const nullHz=44100/Math.PI*Math.atan(2*Math.tan(Math.PI*1000/44100));
   expect(filterResponse(c,.5,1,5,nullHz)).toBeCloseTo(0);
   // The former bright shelf: a low shelf at -12 dB.
   expect(filterResponse(c,.5,1,7,20,.25)).toBeCloseTo(.25,2);
 });
 it('places Mode beside Mix in the same control grid and the visual above',()=>{const html=renderToStaticMarkup(<FxRackEditor rack={{...defaultFx(),order:[5]}} onChange={()=>{}}/>);const grid=html.slice(html.indexOf('class="fx-controls'));expect(grid).toContain('fx-filter-mode');expect(grid.indexOf('Filter Mix')).toBeLessThan(grid.indexOf('Filter mode'));expect(html.indexOf('filter response · drag')).toBeGreaterThan(0);expect(html).toContain('Open a larger filter view');expect(html.indexOf('filter response · drag')).toBeLessThan(html.indexOf('class="fx-controls'));expect(renderToStaticMarkup(<FilterResponse rack={defaultFx()}/>)).not.toContain('NaN');});
});
