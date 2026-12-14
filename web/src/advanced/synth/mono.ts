/** poly: what Poly notes slide from. Absent in sounds from before they could,
 * whose glide time belongs to their mono modes. */
export interface MonoConfig {flags:number;glideMs:number;poly?:number}
export const PolyFrom={Last:1,Nearest:2} as const;
export const defaultMono=():MonoConfig=>({flags:0,glideMs:0});
export function validateMono(value:unknown):MonoConfig {
 const c=(value??defaultMono()) as MonoConfig,poly=c.poly??0;
 if(!Number.isInteger(c.flags)||c.flags<0||c.flags>127||(c.flags&3)>2||((c.flags>>2)&3)>2||!Number.isInteger(c.glideMs)||c.glideMs<0||c.glideMs>5000||![0,1,2].includes(poly))throw Error('Invalid mono settings.');
 return {flags:c.flags,glideMs:c.glideMs,...(poly?{poly}:{})};
}
export const monoEnabled=(p:{mono?:MonoConfig})=>!!((p.mono?.flags??0)&3);
/** How one note slides into the next. */
export interface Glide {ms:number;nearest:boolean;always:boolean;perOctave:boolean}
export const polyGlide=(c:MonoConfig):Glide=>c.poly
 ?{ms:c.glideMs,nearest:c.poly===PolyFrom.Nearest,always:!!(c.flags&16),perOctave:!!(c.flags&32)}
 :{ms:0,nearest:false,always:true,perOctave:false};
export const withPolyGlide=(c:MonoConfig,g:Glide):MonoConfig=>({flags:(c.flags&~48)|(g.always?16:0)|(g.perOctave?32:0),glideMs:g.ms,poly:g.nearest?PolyFrom.Nearest:PolyFrom.Last});
