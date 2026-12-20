// A bounded visual analogy of one reported key; no audio samples or transport.
import {releaseSeconds,exciterValues} from './schema.ts';
import {driveModel,response} from './stringDrive.ts';

export interface MotionInput {values:number[];held:boolean;key:number|null;velocity:number;playing:boolean}
interface Ball {x:number;y:number;speed:number;energy:number;age:number;bounce:number;touching:boolean}
export interface MotionFrame {path:string;amplitude:number;balls:{x:number;y:number;r:number;opacity:number;touching:boolean}[];pickups:number[];bow:number;contact:boolean;active:boolean}
const clamp=(v:number,a=0,b=1)=>Math.max(a,Math.min(b,v));
export class StringMotion {
  private held=false;private key:number|null=null;private last=0;private age=0;private tail=0;private energy=0;private seeded=false;
  private lastImpact=-100;private demoEnd=0;private nextDrop=0;private contact=false;private seed=1234567;private drift=0;private balls:Ball[]=[];
  private random(){this.seed^=this.seed<<13;this.seed^=this.seed>>>17;this.seed^=this.seed<<5;return (this.seed>>>0)/4294967296;}
  replay(now:number,v:number[]){this.begin(now,v,.8);this.held=true;this.demoEnd=now+1.2;}
  private begin(now:number,v:number[],velocity:number){this.seeded=true;this.age=0;this.tail=0;this.energy=v[21]>.5?0:clamp(velocity);this.lastImpact=-100;this.balls=[];this.contact=false;this.nextDrop=0;this.last=now;}
  reset(){this.seeded=false;this.held=false;this.demoEnd=0;this.energy=0;this.balls=[];this.contact=false;}
  frame(now:number,input:MotionInput):MotionFrame {
    const v=input.values,dt=clamp(now-this.last,0,.08);this.last=now;
    if(input.playing&&(!this.demoEnd||input.held)){
      this.demoEnd=0;
      if(input.held&&(!this.held||input.key!==this.key))this.begin(now,v,input.velocity);
      if(!input.held&&this.held)this.tail=0;
      this.held=input.held;this.key=input.key;
    }else if(this.demoEnd){if(now>=this.demoEnd){this.held=false;this.demoEnd=0;this.tail=0;}}
    else if(this.held){this.reset();}
    const kind=Math.round(v[21]*65535);
    const bowed=v[21]>.5,mode=Math.round(v[8]*4),release=releaseSeconds(v[3]*65535);
    this.age+=dt;if(!this.held)this.tail+=dt;
    const alive=this.seeded&&(this.held||this.tail<release);
    const contact=alive&&mode>0&&(v[31]<=.5||!this.held);
    const newContact=contact&&!this.contact;if(newContact)this.nextDrop=0;this.contact=contact;
    const loss=v[1],ring=.15*Math.exp(4.382*v[0]);
    this.energy*=Math.exp(-dt*(1+2.5*loss)/(this.held?Math.max(.15,ring):Math.max(.12,release)));
    if(bowed&&this.held){
      const pulse=kind===exciterValues.tremolo?Math.exp(-2*((this.age*(4+16*v[23]))%1)):1;
      this.energy+=(pulse*Math.pow(v[22],.65)-this.energy)*clamp(dt*(kind===exciterValues.ebow?5:kind===exciterValues.tremolo?65:12));
    }
    if(contact&&mode===3)this.energy*=Math.exp(-dt*18*v[16]*(1-v[9]));
    if(!alive){this.energy*=Math.exp(-dt*15);this.balls=[];}
    if(contact&&v[16]>.001){
      this.nextDrop-=dt;
      const rate=mode===4?(v[17]>0?.5+29.5*v[17]+30*Math.pow(Math.max(0,(v[17]-.8)/.2),2):0):mode===2?8:2+4*v[11];
      if(rate&&this.nextDrop<=0){
        this.drift=.65*this.drift+.35*(2*this.random()-1);
        this.nextDrop+=Math.max(.08,(1+this.drift*v[20])/Math.min(12,rate));
        const x=mode===4?clamp(.05+.9*v[18]+(2*this.random()-1)*.45*v[19],.05,.95):.92;
        if(mode!==3&&(mode===4||this.balls.length===0)){if(this.balls.length<6)this.balls.push({x,y:mode===4?(newContact?77:8):50-30*v[9],speed:mode===4?(newContact?-90:160+180*v[11]):0,energy:v[16],age:0,bounce:0,touching:false});if(mode===4&&newContact){this.energy=clamp(this.energy+.35*v[16]);this.lastImpact=this.age;}}
      }
    }
    for(const b of this.balls){
      b.touching=false;b.age+=dt;b.speed+=(200+550*v[11])*dt;b.y+=b.speed*dt;

    }

    const amplitude=24*clamp(this.energy),time=this.age*(bowed?3+6*v[23]:4.5);
    const model=driveModel(v[27]*65535);
    const bridge=model<3?response(model,v[26],kind===exciterValues.clean):undefined;
    const displacement=(x:number)=>{
      let wave=0;const hardness=bowed?v[23]:v[2],position=.05+.9*v[4];
      for(let n=1;n<=5;++n){const weight=n===1?1:kind===exciterValues.reed?(n===3 ? .18+.2*hardness:.02):
        kind===exciterValues.jet?(n===2 ? .05+.82*hardness:.02):
        kind===exciterValues.ebow?(n===2 ? .74:n===3 ? .36:0)*hardness**2:(.08+.65*hardness)/n;wave+=weight*Math.sin(Math.PI*n*x)*Math.cos(time*n*(1+.09*v[6]*n*n))*Math.sin(Math.PI*n*position);}
      if(!bowed)wave+=.2*v[12]*Math.sin(Math.PI*7*x)*Math.cos(time*12)*Math.exp(-this.age*4);
      if(mode===4)wave+=.2*v[25]*Math.sin(Math.PI*9*x)*Math.cos(time*13)*Math.exp(-(this.age-this.lastImpact)*8);
      // The engine's bridge saturation; the drawing's peak maps to a loud loop level.
      wave=bridge?bridge(wave/1.7):wave/1.7;
      if(!bowed&&v[29]>0){const pin=.05+.9*v[30];wave+=(.4*v[29])*Math.sin(Math.PI*13*x)*Math.cos(time*8)*Math.exp(-8*Math.abs(x-pin));wave*=1-.35*v[29];}
      return clamp(wave,-1,1)*amplitude;
    };
    const wandering=!bowed?v[28]*v[28]*Math.sin(this.age*.8)*2:0;
    for(const b of this.balls){
      const radius=3+3*b.energy+(mode===4?0:3*v[10]);
      const surface=()=>82+displacement(b.x)+wandering*Math.sin(Math.PI*b.x);
      if(b.y+radius>=surface()){
        b.speed=-Math.abs(b.speed)*(mode===2 ? .25:.4+.45*(mode===4?v[24]:v[2]))*(1-.5*v[13]);b.bounce++;b.touching=true;
        this.lastImpact=this.age;this.energy=clamp(this.energy+.35*b.energy);b.energy*=.65;
        b.y=surface()-(3+3*b.energy+(mode===4?0:3*v[10]));
      }
    }
    this.balls=this.balls.filter(b=>b.age<2.5&&b.energy>.03&&b.bounce<5);
    const path=Array.from({length:65},(_,i)=>{const x=i/64;return `${i?'L':'M'}${(30+540*x).toFixed(1)},${(82+(i===0||i===64?0:displacement(x)+wandering*Math.sin(Math.PI*x))).toFixed(1)}`;}).join(' ');
    return {path,amplitude,balls:this.balls.map(b=>({x:30+540*b.x,y:b.y,r:3+3*b.energy+(mode===4?0:3*v[10]),opacity:clamp(b.energy+.2),touching:b.touching})),pickups:[82+displacement(.05+.9*v[5]),82+displacement(.05+.9*v[14])],bow:bowed&&this.held?Math.sin(time*2)*(4+10*v[23]):0,contact,active:amplitude>.08||this.balls.length>0||alive&&((bowed&&this.held&&v[22]>.001)||(contact&&v[16]>.001&&(mode===1||mode===2||mode===4&&v[17]>0)))};
  }
}
