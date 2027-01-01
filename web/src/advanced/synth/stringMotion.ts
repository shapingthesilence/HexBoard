// A bounded visual analogy of one reported key; no audio samples or transport.
import {ringSeconds,releaseSeconds,exciterKind,type ExciterKind} from './schema.ts';
import {driveModel,response} from './stringDrive.ts';

export type Tool=ExciterKind|'sample';
export const toolFor=(v:number[])=>exciterKind(Math.round((v[21]??0)*65535));
// Keep a visible span at both extremes of ratio and fine tuning.
export const partnerSpan=(ratio:number)=>440/(1+.35*ratio);
export interface MotionInput {tone?:number;harmonic?:number;partner?:number;exciter?:Tool;values:number[];held:boolean;key:number|null;velocity:number;playing:boolean}
interface Ball {x:number;y:number;speed:number;energy:number;age:number;bounce:number;touching:boolean}
export interface MotionFrame {companion:string;path:string;amplitude:number;balls:{x:number;y:number;r:number;opacity:number;touching:boolean}[];pickups:number[];tip:{x:number;y:number;angle:number};bead?:{x:number;y:number;r:number;glow:number};contact:boolean;active:boolean}
const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
const continuous=(tool:Tool)=>['natural','clean','brush','tremolo','reed','jet','ebow'].includes(tool);
/** How far the exciter rests above the string, and how long it takes to get there after a release. */
const restLift=6,liftSeconds=.22;
export class StringMotion {
  private beadPickup=0;private tool:Tool="strike";private held=false;private key:number|null=null;private last=0;private age=0;private tail=0;private energy=0;private seeded=false;
  private lastImpact=-100;private demoEnd=0;private nextDrop=0;private contact=false;private seed=1234567;private drift=0;private balls:Ball[]=[];private pose={x:0,y:-restLift,angle:0};
  private random(){this.seed^=this.seed<<13;this.seed^=this.seed>>>17;this.seed^=this.seed<<5;return (this.seed>>>0)/4294967296;}
  replay(now:number,v:number[],tool:Tool=toolFor(v)){this.begin(now,v,.8,tool);this.held=true;this.demoEnd=now+1.2;}
  private begin(now:number,v:number[],velocity:number,tool:Tool){this.tool=tool;this.seeded=true;this.age=0;this.tail=0;this.energy=continuous(tool)?0:clamp(velocity)*(tool==="plectrum"?v[22]:1);this.lastImpact=-100;this.balls=[];this.contact=false;this.nextDrop=0;this.last=now;}
  reset(){this.seeded=false;this.held=false;this.demoEnd=0;this.energy=0;this.balls=[];this.contact=false;}
  frame(now:number,input:MotionInput):MotionFrame {
    const v=input.values,kind=input.exciter??toolFor(v),dt=clamp(now-this.last,0,.08);this.last=now;
    if(input.playing&&(!this.demoEnd||input.held)){
      this.demoEnd=0;
      if(input.held&&(!this.held||input.key!==this.key||kind!==this.tool))this.begin(now,v,input.velocity,kind);
      if(!input.held&&this.held)this.tail=0;
      this.held=input.held;this.key=input.key;
    }else if(this.demoEnd){if(now>=this.demoEnd){this.held=false;this.demoEnd=0;this.tail=0;}}
    else if(this.held){this.reset();}

    const sustained=continuous(kind),mode=Math.round(v[8]*4),release=releaseSeconds(v[3]*65535);
    this.age+=dt;if(!this.held)this.tail+=dt;
    const alive=this.seeded&&(this.held||this.tail<release);
    const contact=alive&&mode>0&&(v[31]<=.5||!this.held);
    const newContact=contact&&!this.contact;if(newContact)this.nextDrop=0;this.contact=contact;
    const ring=ringSeconds(v[0]*65535,v[1]);
    this.energy*=Math.exp(-dt*3/(this.held?Math.max(.15,ring):Math.max(.12,release)));
    const stroke=this.age*(4+16*v[23]);
    if(sustained&&this.held){
      const pulse=kind==='tremolo'?Math.exp(-2*(stroke%1)):kind==='brush'?.8+.2*Math.sin(stroke*4):1;
      this.energy+=(pulse*Math.pow(v[22],.65)-this.energy)*clamp(dt*(kind==='ebow'?5:kind==='tremolo'?65:12));
    }
    if(contact&&mode===3)this.energy*=Math.exp(-dt*18*v[16]*(1-v[9]));
    if(!alive){this.energy*=Math.exp(-dt*15);this.balls=[];}
    if(contact&&(mode===1||mode===4)&&v[16]>.001){
      this.nextDrop-=dt;
      const rate=mode===4?(v[17]>0?.5+29.5*v[17]+30*Math.pow(Math.max(0,(v[17]-.8)/.2),2):0):2+4*v[11];
      if(rate&&this.nextDrop<=0){
        this.drift=.65*this.drift+.35*(2*this.random()-1);
        this.nextDrop+=Math.max(.08,(1+this.drift*v[20])/Math.min(12,rate));
        const x=mode===4?clamp(.05+.9*v[18]+(2*this.random()-1)*.45*v[19],.05,.95):.92;
        if(mode===4||this.balls.length===0){if(this.balls.length<6)this.balls.push({x,y:mode===4?(newContact?77:8):50-30*v[9],speed:mode===4?(newContact?-90:160+180*v[11]):0,energy:v[16],age:0,bounce:0,touching:false});if(mode===4&&newContact){this.energy=clamp(this.energy+.35*v[16]);this.lastImpact=this.age;}}
      }
    }
    for(const b of this.balls){
      b.touching=false;b.age+=dt;b.speed+=(200+550*v[11])*dt;b.y+=b.speed*dt;

    }

    const amplitude=24*clamp(this.energy),time=this.age*(sustained?3+6*v[23]:4.5);
    const model=driveModel(v[27]*65535);
    const bridge=model<3?response(model,v[26],kind==='clean'):undefined;
    const feedback=kind==='reed'||kind==='jet'||kind==='ebow';
    const color=v[23]<=.4?1.5*v[23]:1-(1-v[23])*2/3;
    const rough=feedback?clamp((color-.6)/.4):0;
    const hardness=feedback?color:kind==='plectrum'?v[22]:kind==='felt'?.4*v[2]:sustained?v[23]:v[2];
    const position=.05+.9*v[4];
    const displacement=(x:number)=>{
      let wave=0;
      for(let n=1;n<=5;++n){const weight=n===1?1:kind==='reed'?(n===3 ? .18+.2*hardness:.02):
        kind==='jet'?(n===2 ? .05+.82*hardness:.02):
        kind==='ebow'?(n===2 ? .74:n===3 ? .36:0)*hardness**2:(.08+.65*hardness)/n;wave+=weight*Math.sin(Math.PI*n*x)*Math.cos(time*n*(1+.09*v[6]*n*n))*Math.sin(Math.PI*n*position);}
      if(rough>0)wave+=.24*rough*Math.sin(Math.PI*7*x)*Math.sin(time*3.7+Math.sin(time*5));
      if(!sustained)wave+=.2*v[12]*Math.sin(Math.PI*7*x)*Math.cos(time*12)*Math.exp(-this.age*4);
      if(mode===4)wave+=.2*v[25]*Math.sin(Math.PI*9*x)*Math.cos(time*13)*Math.exp(-(this.age-this.lastImpact)*8);
      // The engine's bridge saturation; the drawing's peak maps to a loud loop level.
      wave=bridge?bridge(wave/1.7):wave/1.7;
      const n=input.harmonic??2;
      wave+=(.75*Math.sin(Math.PI*n*x)*Math.cos(time*n)-wave)*v[29];
      return clamp(wave,-1,1)*amplitude;
    };
    const wandering=!sustained&&alive?v[28]*v[28]*Math.sin(this.age*.8)*2:0;
    const surface=(x:number)=>82+displacement(x)+wandering*Math.sin(Math.PI*x);
    for(const b of this.balls){
      const radius=3+3*b.energy+(mode===4?0:3*v[10]);
      if(b.y+radius>=surface(b.x)){
        b.speed=-Math.abs(b.speed)*(.4+.45*(mode===4?v[24]:v[2]))*(1-.5*v[13]);b.bounce++;b.touching=true;
        this.lastImpact=this.age;this.energy=clamp(this.energy+.35*b.energy);b.energy*=.65;
        b.y=surface(b.x)-(3+3*b.energy+(mode===4?0:3*v[10]));
      }
    }
    this.balls=this.balls.filter(b=>b.age<2.5&&b.energy>.03&&b.bounce<5);
    const path=Array.from({length:65},(_,i)=>{const x=i/64;return `${i?'L':'M'}${(30+540*x).toFixed(1)},${(i===0||i===64?82:surface(x)).toFixed(1)}`;}).join(' ');
    const positions=[5,14].map(i=>.05+.9*v[i]);
    const pickups=positions.map(surface);
    const x=position;
    const tip={x:30+540*x,y:surface(x),angle:0};
    if(!this.held){
      // Leave the string gradually from wherever the gesture ended.
      const t=this.seeded?clamp(this.tail/liftSeconds):1,left=1-t*t*(3-2*t);
      tip.x+=this.pose.x*left;tip.y+=this.pose.y*left-restLift*(1-left);tip.angle=this.pose.angle*left;
    }else if(kind==='natural'||kind==='clean'){
      const slide=Math.sin(time*2)*(4+10*v[23]);
      tip.x+=slide;tip.y+=.4*slide;
    }else if(kind==='tremolo'){
      tip.angle=28*Math.sin(Math.PI*stroke);
      tip.y-=Math.abs(tip.angle)*.35;
    }else if(kind==='brush')tip.angle=17*Math.sin(stroke*4);
    else if(sustained)tip.y-=3+2*Math.sin(time*3);
    else {
      const progress=clamp(this.age*(kind==='plectrum'?4+10*v[23]:kind==='scrape'?3:7));
      if(kind==='plectrum'||kind==='pluck')tip.angle=32*progress;
      if(kind==='scrape')tip.x+=16*(progress-1);
      tip.y-=9*(kind==='double'&&this.age<.24?Math.abs(Math.sin(this.age*Math.PI/.12)):progress);
    }
    if(this.held)this.pose={x:tip.x-(30+540*x),y:tip.y-surface(x),angle:tip.angle};
    let bead:MotionFrame['bead'];
    if(contact&&mode===2&&v[16]>.001){
      // Follow pickup motion without feeding the tap back into the string.
      // Keep the bead at one pickup for this gesture so it cannot jump
      // across the display each time the waveform crosses zero.
      if(newContact)this.beadPickup=Math.abs(pickups[1]-82)>Math.abs(pickups[0]-82)?1:0;
      const i=this.beadPickup;
      const peak=Math.max(Math.abs(pickups[0]-82),Math.abs(pickups[1]-82));
      const gap=5*v[9]**2,r=3+3*v[10];
      const level=clamp((peak-gap)*.5)*v[16];
      const lift=Math.abs(Math.sin(this.age*(12+18*v[11])/(1+v[10])));
      bead={x:30+540*positions[i],y:pickups[i]-r-gap-7*level*lift,r,glow:level*(1-v[13]*lift)};
    }
    const ratio=input.partner||1,span=partnerSpan(ratio);
    const brightness=(input.tone??50)/100;
    const phase=time*Math.min(6,ratio);
    const companion=input.partner?Array.from({length:49},(_,i)=>{
      const x=i/48;
      const fundamental=Math.sin(Math.PI*x)*Math.cos(phase);
      const upper=.34*Math.sin(2*Math.PI*x)*Math.cos(2*phase)+.22*Math.sin(3*Math.PI*x)*Math.cos(3*phase);
      const y=amplitude*.48*Math.sqrt(v[30])*(fundamental+brightness*upper);
      return `${i?'L':'M'}${(130+span*x).toFixed(1)},${y.toFixed(1)}`;
    }).join(' '):'';
    return {companion,path,amplitude,balls:this.balls.map(b=>({x:30+540*b.x,y:b.y,r:3+3*b.energy+(mode===4?0:3*v[10]),opacity:clamp(b.energy+.2),touching:b.touching})),
      pickups,tip,bead,contact,active:amplitude>.08||this.seeded&&!this.held&&this.tail<liftSeconds||this.balls.length>0||alive&&((sustained&&this.held&&v[22]>.001)||(contact&&v[16]>.001&&(mode===1||mode===4&&v[17]>0)))};
  }
}
