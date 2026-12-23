/** poly: what Poly notes slide from, plus GlideOff while glide is switched off
 * (in any mode) and its time is kept. Absent in sounds from before Poly could
 * glide, whose time belongs to their mono modes. */
export interface MonoConfig {flags:number;glideMs:number;poly?:number}
export const PolyFrom={Last:1,Nearest:2} as const;
export const GlideOff=4;
export const defaultMono=():MonoConfig=>({flags:0,glideMs:0});
export function validateMono(value:unknown):MonoConfig {
 const c=(value??defaultMono()) as MonoConfig,poly=c.poly??0;
 if(!Number.isInteger(c.flags)||c.flags<0||c.flags>127||(c.flags&3)>2||((c.flags>>2)&3)>2||!Number.isInteger(c.glideMs)||c.glideMs<0||c.glideMs>5000||![0,1,2,4,5,6].includes(poly))throw Error('Invalid mono settings.');
 return {flags:c.flags,glideMs:c.glideMs,...(poly?{poly}:{})};
}
export const monoEnabled=(p:{mono?:MonoConfig})=>!!((p.mono?.flags??0)&3);
/** How one note slides into the next. */
export interface Glide {on:boolean;ms:number;nearest:boolean;always:boolean;perOctave:boolean}
export const defaultGlideMs=100;
/** The glide as its controls show it. A sound that never had one starts with
 * every note sliding from the last (MonoSynth::Config::withGlide). */
export function glideOf(c:MonoConfig):Glide {
 const from=(c.poly??0)&3;
 return {on:!((c.poly??0)&GlideOff)&&c.glideMs>0&&(!!(c.flags&3)||from>0),ms:c.glideMs||defaultGlideMs,nearest:from===PolyFrom.Nearest,always:!!(c.flags&16)||(!c.glideMs&&!from),perOctave:!!(c.flags&32)};
}
export function withGlide(c:MonoConfig,g:Glide):MonoConfig {
 const poly=(c.flags&3?(c.poly??0)&3:g.nearest?PolyFrom.Nearest:PolyFrom.Last)|(g.on?0:GlideOff);
 return validateMono({flags:(c.flags&~48)|(g.always?16:0)|(g.perOctave?32:0),glideMs:g.ms,poly});
}
/** Glide that sounds keeps sounding in another voice mode. */
export function withVoices(c:MonoConfig,mode:number):MonoConfig {
 const g=glideOf(c),next={...c,flags:(c.flags&~3)|mode};
 return g.on&&!glideOf(next).on?withGlide(next,{...g,nearest:false}):next;
}
