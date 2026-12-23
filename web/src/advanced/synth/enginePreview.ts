import {pairPitch,pairPan,keySource,coarseTarget,coarseSpan,pitchTarget,pitchWords,springSigned} from './modSpring.ts';
import {detailBase,physicalTargetCount,routeDepth} from './physicalRoutes.ts';
import {VisualPreview} from './visualPreview.ts';
import {connectionScale,cellOf} from './physicalMatrixData.ts';
import {effectiveParameters, physicalReading, type PhysicalPreset} from './schema.ts';

export class PhysicalPreview extends VisualPreview {
  constructor(private preset: PhysicalPreset, origin = performance.now()) { super(physicalTargetCount, 2, origin, 9, [5,6,10,11,7,8]); this.setSpring(preset.effects); this.advance(origin); }
  configure(preset: PhysicalPreset, connected: boolean, pressure: number) { this.preset = preset; this.connected = connected; this.pressure = pressure; this.setSpring(preset.effects); }
  protected sample(now: number) {
    const {settings}=this.preset.modulation;
    this.sampleSources([settings,settings.slice(pitchWords.secondMod,pitchWords.secondRoutes)],now);
    this.sources[keySource]=this.expression?.keyTracking??0;
    const values = effectiveParameters(this.preset, this.sources, this.levels);
    for (let i = 0; i < values.length; ++i) this.parameters[i] = values[i];
    // Pitch, as the knob shows it: the stored word plus its routes, on the same 0…1 scale.
    const moved=(target:number)=>this.sources.reduce((sum,source,i)=>sum+connectionScale(this.preset.matrix,cellOf(target,i),this.sources)*physicalReading(this.preset,target,i,source,this.levels)*routeDepth(this.preset,target,i)/65536,0);
    for(let id=35;id<physicalTargetCount;id++){
      if(id===pairPitch)continue;
      const value=detailBase(this.preset,id)/65535+moved(id)*(id===35||id===38||id===pairPan?.5:1);
      this.parameters[id]=Math.max(0,Math.min(1,value));
    }
    const dial=(target:number,base:number)=>{
      const value=base+moved(target);
      return (32768+Math.max(-1,Math.min(1,value))*32767)/65535;
    };
    this.parameters[pitchTarget]=dial(pitchTarget,springSigned(settings[pitchWords.pitch]));
    this.parameters[pairPitch]=dial(pairPitch,springSigned(detailBase(this.preset,pairPitch)));
    this.parameters[coarseTarget]=dial(coarseTarget,settings[pitchWords.coarse]/coarseSpan-1);
  }
}
