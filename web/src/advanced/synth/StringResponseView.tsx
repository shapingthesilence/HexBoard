import {useCallback, useMemo} from 'react';
import {CanvasPlot, type PlotColors} from './CanvasPlot.tsx';
import {PreviewValues} from './SynthVisualPreview.tsx';
import {exciterValues,ringSeconds,releaseSeconds} from './schema.ts';
import {driveModel,driveName,driveWords,harmonics,response} from './stringDrive.ts';

const inputIds=[0,3,26,27,28,21,1] as const;
const settle=(v:number)=>Math.round(v*1000)/1000;
const width=480,height=106;
export function StringResponseView({disabled}:{disabled:boolean}){
  return <PreviewValues ids={inputIds}>{([ring,release,drive,character,wander,exciter,loss])=>
    <ResponsePlot loss={settle(loss)} ring={settle(ring)} release={settle(release)} drive={settle(drive)}
      model={driveModel(character*65535)} wander={settle(wander)} exciter={Math.round(exciter*65535)} disabled={disabled}/>}
  </PreviewValues>;
}

function ResponsePlot({loss,ring,release,drive,model,wander,exciter,disabled}:{
  loss:number; ring:number; release:number; drive:number; model:number; wander:number; exciter:number; disabled:boolean;
}){
  const seconds=ringSeconds(ring*65535,loss),tail=releaseSeconds(release*65535);
  const cleanBow=exciter===exciterValues.clean;
  const data=useMemo(()=>{
    const shape=response(model,drive,cleanBow),bars=harmonics(shape);
    const curve=Float32Array.from({length:129},(_,i)=>shape(i/64-1));
    const clean=new Float32Array(512),wet=new Float32Array(512);
    const hold=Math.min(seconds*.2,2.5),after=tail,total=hold+after*.67;
    let phase=0;
    for(let i=0;i<512;i++){
      const t=total*i/511;
      const amp=Math.exp(-6.907755*(Math.min(hold,t)/seconds+Math.max(0,t-hold)/after));
      phase+=Math.PI/16*(1+wander*wander*.12*Math.sin(i*.03));
      const x=Math.sin(phase);
      clean[i]=amp*x;
      wet[i]=model>=3?amp*shape(x):shape(clean[i]);
    }
    return {curve,bars,clean,wet,off:hold/total};
  },[seconds,tail,drive,model,wander,cleanBow]);

  const paint=useCallback((ctx:CanvasRenderingContext2D,c:PlotColors)=>{
    const {curve,bars,clean,wet,off}=data;
    ctx.save();
    ctx.lineJoin=ctx.lineCap='round';
    ctx.font='11px '+c.font;
    ctx.fillStyle=c.text;
    ctx.fillText('Drive',10,14);
    ctx.fillText('Harmonics',98,14);
    ctx.fillText('Ring & release',248,14);
    const top=20,mid=53,bottom=86,barX=98,ringX=248,ringWidth=width-ringX-10;
    const gradient=ctx.createLinearGradient(0,top,0,bottom);
    gradient.addColorStop(0,c.accent);gradient.addColorStop(1,c.trace);
    const line=(x:number,y:number,u:number,v:number)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
    };
    ctx.strokeStyle=c.border;ctx.lineWidth=1;
    ctx.strokeRect(10,top,66,66);
    line(10,mid,76,mid);line(43,top,43,bottom);line(barX,bottom,229,bottom);line(ringX,mid,width-10,mid);
    ctx.setLineDash([3,4]);ctx.strokeStyle=c.text;ctx.globalAlpha=.45;
    line(10,bottom,76,top);
    const lift=ringX+ringWidth*off;
    line(lift,top,lift,bottom);ctx.setLineDash([]);
    const trace=(a:Float32Array,x:number,w:number)=>{
      ctx.beginPath();
      a.forEach((v,i)=>ctx.lineTo(x+w*i/(a.length-1),mid-32*v));
      ctx.stroke();
    };
    trace(clean,ringX,ringWidth);
    ctx.globalAlpha=disabled ? .45:1;
    ctx.lineWidth=2;ctx.strokeStyle=gradient;
    trace(curve,10,66);
    ctx.lineWidth=1.5;trace(wet,ringX,ringWidth);
    for(let i=0;i<bars.length;i++){
      const h=66*Math.min(1,Math.max(0,1+Math.log10(Math.max(.001,bars[i]))/3));
      const x=barX+11*i;
      ctx.fillStyle=c.text;ctx.save();ctx.globalAlpha=.09;ctx.fillRect(x,top,8,66);ctx.restore();
      ctx.fillStyle=gradient;ctx.fillRect(x,bottom-h,8,h);
      ctx.fillStyle=c.text;ctx.textAlign='center';if(!i||i%2)ctx.fillText(String(i+1),x+4,100);
    }
    ctx.textAlign='left';ctx.fillStyle=c.text;
    ctx.fillText(Math.round(drive*100)+'% drive',10,100);
    ctx.fillText('Key up',Math.min(width-52,lift),100);
    ctx.fillStyle=c.accent;ctx.textAlign='right';ctx.fillText(driveName(model),width-10,14);
    ctx.restore();
  },[data,drive,model,disabled]);
  const label=driveName(model)+' drive '+Math.round(drive*100)+'%, test wave, first twelve harmonics, ring '+seconds.toFixed(2)+' s, release '+tail.toFixed(2)+' s';
  return <CanvasPlot className="string-response-plot" width={width} height={height} role="img" aria-label={label} paint={paint}/>;
}

export const driveGlyphs=driveWords.map((_,model)=>{
  const shape=response(model,1);
  return Array.from({length:49},(_,i)=>(i?'L':'M')+i+' '+(14-12*shape(i/24-1)).toFixed(1)).join('');
});
