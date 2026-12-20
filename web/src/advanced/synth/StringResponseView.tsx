import {useCallback, useMemo} from 'react';
import {CanvasPlot, type PlotColors} from './CanvasPlot.tsx';
import {PreviewValues} from './SynthVisualPreview.tsx';
import {exciterValues,releaseSeconds} from './schema.ts';
import {driveModel,driveName,driveWords,harmonics,response} from './stringDrive.ts';

const inputIds=[0,3,26,27,28,21] as const;
const settle=(v:number)=>Math.round(v*1000)/1000;
const width=600,height=156;
export function StringResponseView({disabled}:{disabled:boolean}){
  return <PreviewValues ids={inputIds}>{([ring,release,drive,character,wander,exciter])=>
    <ResponsePlot ring={settle(ring)} release={settle(release)} drive={settle(drive)}
      model={driveModel(character*65535)} wander={settle(wander)} exciter={Math.round(exciter*65535)} disabled={disabled}/>}
  </PreviewValues>;
}

function ResponsePlot({ring,release,drive,model,wander,exciter,disabled}:{
  ring:number; release:number; drive:number; model:number; wander:number; exciter:number; disabled:boolean;
}){
  const seconds=.15*Math.exp(4.38202663*ring),tail=releaseSeconds(release*65535);
  const reference=exciter===exciterValues.brush ? .035:exciter===exciterValues.plectrum ? .08:
    exciter===exciterValues.natural ? .09:exciter===exciterValues.clean ? .8:1;
  const data=useMemo(()=>{
    const shape=response(model,drive,reference),bars=harmonics(shape);
    const curve=Float32Array.from({length:129},(_,i)=>shape(i/64-1));
    const clean=new Float32Array(512),wet=new Float32Array(512);
    const hold=Math.min(seconds*.2,2.5),after=Math.min(seconds,tail),total=hold+after*.67;
    let phase=0;
    for(let i=0;i<512;i++){
      const t=total*i/511;
      const amp=Math.exp(-6.907755*(Math.min(hold,t)/seconds+Math.max(0,t-hold)/after));
      phase+=Math.PI/16*(1+wander*wander*.12*Math.sin(i*.03));
      const x=Math.sin(phase);
      clean[i]=amp*x;
      wet[i]=model>=6?amp*shape(x):shape(clean[i]);
    }
    return {curve,bars,clean,wet,off:hold/total};
  },[seconds,tail,drive,model,wander,reference]);

  const paint=useCallback((ctx:CanvasRenderingContext2D,c:PlotColors)=>{
    const {curve,bars,clean,wet,off}=data;
    ctx.save();
    ctx.lineJoin=ctx.lineCap='round';
    ctx.font='12px '+c.font;
    ctx.fillStyle=c.text;
    ctx.fillText('Input → output',10,16);
    ctx.fillText('Harmonics',138,16);
    ctx.fillText('Ring & release',326,16);
    const gradient=ctx.createLinearGradient(0,26,0,132);
    gradient.addColorStop(0,c.accent);gradient.addColorStop(1,c.trace);
    const line=(x:number,y:number,u:number,v:number)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
    };
    ctx.strokeStyle=c.border;ctx.lineWidth=1;
    ctx.strokeRect(10,26,106,106);
    line(10,79,116,79);line(63,26,63,132);line(138,132,303,132);line(326,79,590,79);
    ctx.setLineDash([3,4]);ctx.strokeStyle=c.text;ctx.globalAlpha=.45;
    line(10,132,116,26);
    const lift=326+264*off;
    line(lift,26,lift,132);ctx.setLineDash([]);
    const trace=(a:Float32Array,x:number,w:number)=>{
      ctx.beginPath();
      a.forEach((v,i)=>ctx.lineTo(x+w*i/(a.length-1),79-52*v));
      ctx.stroke();
    };
    trace(clean,326,264);
    ctx.globalAlpha=disabled ? .45:1;
    ctx.lineWidth=2.3;ctx.strokeStyle=gradient;
    trace(curve,10,106);
    ctx.lineWidth=1.6;trace(wet,326,264);
    for(let i=0;i<bars.length;i++){
      const h=104*Math.min(1,Math.max(0,1+Math.log10(Math.max(.001,bars[i]))/3));
      ctx.fillStyle=c.text;ctx.save();ctx.globalAlpha=.09;ctx.fillRect(138+14*i,28,9,104);ctx.restore();
      ctx.fillStyle=gradient;ctx.fillRect(138+14*i,132-h,9,h);
      ctx.fillStyle=c.text;ctx.textAlign='center';ctx.fillText(String(i+1),143+14*i,147);
    }
    ctx.textAlign='left';ctx.fillStyle=c.text;
    ctx.fillText(Math.round(drive*100)+'% drive',10,147);
    ctx.fillText('Key up',Math.min(548,lift),147);
    ctx.fillStyle=c.accent;ctx.textAlign='right';ctx.fillText(driveName(model),590,16);
    ctx.restore();
  },[data,drive,model,disabled]);
  const label=driveName(model)+' drive '+Math.round(drive*100)+'%, test wave, first twelve harmonics, ring '+seconds.toFixed(2)+' s, release '+tail.toFixed(2)+' s';
  return <CanvasPlot className="string-response-plot" width={width} height={height} role="img" aria-label={label} paint={paint}/>;
}

export const driveGlyphs=driveWords.map((_,model)=>{
  const shape=response(model,1);
  return Array.from({length:49},(_,i)=>(i?'L':'M')+i+' '+(14-12*shape(i/24-1)).toFixed(1)).join('');
});
