// Finds where an attack clip, as Sync's import editor made it (a trimmed
// region of a recording with DC removed, normalized, linear fades, 16-bit),
// sits inside a longer recording, so the sound can play that recording with
// Start/Length/Fade/Gain settings instead of its own copy. The fit reads the
// region, both fades and the level; `residualDb` says how much of the clip the
// settings do not reproduce (resampling and DC differences, or a different
// take altogether).

/** Interleaved 16-bit PCM and its channel count. */
export interface Pcm {frames:ArrayLike<number>;channels:1|2}
export interface AttackMatch {
 /** First frame of the clip in the recording, and its frames. */
 start:number;frames:number;
 /** Fade lengths in frames, as the editor made them. */
 fadeIn:number;fadeOut:number;
 /** Clip level over the recording's: the Gain trim. */
 gain:number;
 /** Energy the settings leave out, against the clip's (dB). */
 residualDb:number;
 /** How alike the two are where the clip is unfaded (normalized correlation). */
 correlation:number;
}

const frameCount=(p:Pcm)=>Math.floor(p.frames.length/p.channels);
function mono(p:Pcm){const n=frameCount(p),out=new Float64Array(n);for(let i=0;i<n;++i){let s=0;for(let c=0;c<p.channels;++c)s+=p.frames[i*p.channels+c];out[i]=s/p.channels;}return out;}

// In-place radix-2 FFT (re, im of a power-of-two length).
function fft(re:Float64Array,im:Float64Array,inverse=false){
 const n=re.length;
 for(let i=1,j=0;i<n;++i){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let len=2;len<=n;len<<=1){
  const angle=2*Math.PI/len*(inverse?1:-1),wr=Math.cos(angle),wi=Math.sin(angle);
  for(let i=0;i<n;i+=len){let ur=1,ui=0;for(let j=0;j<len/2;++j){
   const a=i+j,b=a+len/2,tr=re[b]*ur-im[b]*ui,ti=re[b]*ui+im[b]*ur;
   re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;const nr=ur*wr-ui*wi;ui=ur*wi+ui*wr;ur=nr;}}
 }
 if(inverse)for(let i=0;i<n;++i){re[i]/=n;im[i]/=n;}
}
/** Normalized correlation of `template` against every position in `signal`
 * (mean removed per window, so a DC difference does not matter). */
export function slidingCorrelation(signal:Float64Array,template:Float64Array){
 const m=template.length,positions=signal.length-m+1;if(positions<1||m<2)return new Float64Array(0);
 let size=1;while(size<signal.length+m)size<<=1;
 const tMean=template.reduce((a,b)=>a+b,0)/m,t=template.map(v=>v-tMean),tNorm=Math.sqrt(t.reduce((a,b)=>a+b*b,0));
 const ar=new Float64Array(size),ai=new Float64Array(size),br=new Float64Array(size),bi=new Float64Array(size);
 ar.set(signal);for(let i=0;i<m;++i)br[i]=t[m-1-i];
 fft(ar,ai);fft(br,bi);
 for(let i=0;i<size;++i){const r=ar[i]*br[i]-ai[i]*bi[i],im=ar[i]*bi[i]+ai[i]*br[i];ar[i]=r;ai[i]=im;}
 fft(ar,ai,true);
 const sum=new Float64Array(signal.length+1),sq=new Float64Array(signal.length+1);
 for(let i=0;i<signal.length;++i){sum[i+1]=sum[i]+signal[i];sq[i+1]=sq[i]+signal[i]*signal[i];}
 const out=new Float64Array(positions);
 for(let k=0;k<positions;++k){
  const s=sum[k+m]-sum[k],e=sq[k+m]-sq[k]-s*s/m,norm=Math.sqrt(Math.max(e,0))*tNorm;
  out[k]=norm>1e-9?ar[k+m-1]/norm:0;
 }
 return out;
}

// Least squares clip ≈ g·x + d over the given frames (x: the recording).
function fitLevel(clip:Float64Array,x:Float64Array,begin:number,end:number,weight?:(i:number)=>number){
 let sw=0,sx=0,sy=0,sxx=0,sxy=0;
 for(let i=begin;i<end;++i){const w=weight?weight(i):1;if(!w)continue;const a=x[i]*w,b=clip[i];sw+=w*w;sx+=a*w;sy+=b*w;sxx+=a*a;sxy+=a*b;}
 const det=sxx*sw-sx*sx;if(Math.abs(det)<1e-12)return {g:sxx>0?sxy/sxx:0,d:0};
 return {g:(sxy*sw-sx*sy)/det,d:(sxx*sy-sx*sxy)/det};
}
// The fade length (frames) that best explains the clip's first `span` frames
// given its model m (the unfaded clip): fade(i) = i/f for i < f. Where the
// recording is near silence many lengths fit alike; the shortest of those
// wins, as the editor's fades are short unless someone chose otherwise.
function bestFade(clip:Float64Array,m:Float64Array,span:number,preferred=0){
 const n=Math.min(span,clip.length);
 const flat=new Float64Array(n+1);for(let i=n-1;i>=0;--i){const e=clip[i]-m[i];flat[i]=flat[i+1]+e*e;}
 const errors=new Float64Array(n);errors[0]=flat[0];let lowest=flat[0];
 for(let f=1;f<n;++f){let e=flat[f];for(let i=0;i<f&&e<=errors[0]*4;++i){const d=clip[i]-m[i]*i/f;e+=d*d;}errors[f]=e;lowest=Math.min(lowest,e);}
 let energy=0;for(let i=0;i<n;++i)energy+=clip[i]*clip[i];
 const enough=lowest+Math.max(1e-6*energy,1);
 if(preferred&&preferred<n&&errors[preferred]<=enough)return preferred;
 for(let f=0;f<n;++f)if(errors[f]<=enough)return f;
 return 0;
}
const fadeAt=(i:number,frames:number,fadeIn:number,fadeOut:number)=>Math.max(0,Math.min(1,fadeIn?i/fadeIn:1,fadeOut?(frames-1-i)/fadeOut:1));

/** Where `clip` sits in `recording` (same channel count), or undefined when it
 * does not: `minCorrelation` is how alike the two must be to fit them at all;
 * `rate` is the clip's sample rate (for the editor's default fade). */
export function matchAttack(clip:Pcm,recording:Pcm,minCorrelation=.8,rate=32000):AttackMatch|undefined{
 if(clip.channels!==recording.channels)return undefined;
 const length=frameCount(clip),total=frameCount(recording);if(length<16||length>total)return undefined;
 const c=mono(clip),r=mono(recording);
 // Align on the clip's middle, clear of any fade the editor may have made.
 const head=Math.floor(length/8),tail=Math.floor(length/4),template=c.subarray(head,length-tail);
 const scores=slidingCorrelation(r.subarray(0,total-tail),template);
 let at=-1,best=-1;for(let k=0;k<scores.length;++k)if(scores[k]>best){best=scores[k];at=k;}
 const start=at-head;if(best<minCorrelation||start<0||start+length>total)return undefined;
 // Per channel, frame by frame: the recording under the clip.
 const ch=clip.channels,n=length*ch,cl=new Float64Array(n),x=new Float64Array(n);
 for(let i=0;i<n;++i){cl[i]=clip.frames[i];x[i]=recording.frames[start*ch+i];}
 const frameOf=(i:number)=>Math.floor(i/ch);
 // The level where the clip is unfaded: the largest windowed ratio of clip to
 // recording (a long fade can cover most of the clip, even its middle).
 // (with the DC the clip's own preparation removed, used only to find the fades).
 const window=64;let g=0,d=0;{const ratios:number[]=[],weights:number[]=[];let most=0,at=-1;
  for(let w=0;w*window<length;++w){let cx=0,xx=0;for(let i=w*window*ch;i<Math.min(length,(w+1)*window)*ch;++i){cx+=cl[i]*x[i];xx+=x[i]*x[i];}ratios.push(xx?cx/xx:0);weights.push(xx);most=Math.max(most,xx);}
  for(let w=0;w<ratios.length;++w){if(weights[w]<most*1e-3)continue;const pair=w+1<ratios.length&&weights[w+1]>=most*1e-3?(ratios[w]+ratios[w+1])/2:ratios[w];if(pair>g){g=pair;at=w;}}
  if(at>=0)({g,d}=fitLevel(cl,x,at*window*ch,Math.min(length,(at+2)*window)*ch));}
 if(g<=0)return undefined;
 const monoOf=(a:Float64Array)=>{const out=new Float64Array(length);for(let i=0;i<length;++i){let s=0;for(let k=0;k<ch;++k)s+=a[i*ch+k];out[i]=s;}return out;};
 const backwards=(a:Float64Array)=>a.slice().reverse();
 const clipMono=monoOf(cl),xMono=monoOf(x);
 // Each fade with that level, then the level again with both, twice.
 let fadeIn=0,fadeOut=0;
 for(let pass=0;pass<2;++pass){
  const model=xMono.map(v=>v*g+d*ch);
  fadeIn=bestFade(clipMono,model,length);
  // Where any length fits alike, the editor's default 2 ms closing fade.
  fadeOut=bestFade(backwards(clipMono),backwards(model),length-fadeIn,Math.round(rate*.002));
  ({g,d}=fitLevel(cl,x,0,n,i=>fadeAt(frameOf(i),length,fadeIn,fadeOut)));
 }
 // What the settings can play: the recording scaled and faded, no DC term.
 let energy=0,error=0;
 for(let i=0;i<n;++i){const f=fadeAt(frameOf(i),length,fadeIn,fadeOut),y=Math.max(-32768,Math.min(32767,Math.round(g*x[i]*f)));energy+=cl[i]*cl[i];error+=(cl[i]-y)**2;}
 return {start,frames:length,fadeIn,fadeOut,gain:g,residualDb:10*Math.log10(Math.max(error,1e-9)/Math.max(energy,1e-9)),correlation:best};
}
