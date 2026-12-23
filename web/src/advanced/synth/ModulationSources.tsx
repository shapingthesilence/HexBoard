import type {HTMLAttributes} from 'react';
import {sourceNames,sourcePalette} from './modulation.ts';
import {ModSourceButton} from './SynthControls.tsx';
import {modSourceHelp} from './ModSourceEditor.tsx';
import {sourceClickTool} from './modulationTargeting.ts';
import {routeCount} from './SynthShell.tsx';
import {S,wavetableSourceIds} from './wavetableSchema.ts';

type Props={
  keyTracking?:boolean;
  localId?:(id:number)=>number;
  selected?:number; locked:boolean; editor?:number;
  count:(id:number)=>number;
  events:(id:number)=>HTMLAttributes<HTMLButtonElement>;
  dragged:()=>boolean;
  select:(id:number|undefined,locked:boolean)=>void;
  edit:(id:number|undefined)=>void;
};

// Both instruments present the same sources. Only storage and event handlers use local IDs.
export function ModulationSources({keyTracking=true,localId,selected,locked,editor,count,events,dragged,select,edit}:Props){
  return wavetableSourceIds.map(source=>{
    const id=localId?localId(source):source;
    if(id<0||(!keyTracking&&source===S.KeyTracking))return null;
    const label=sourceNames[source],active=selected===id;
    const editable=source===S.Pressure||source===S.TiltX||source===S.TiltY||(source>=S.Env1&&source<=S.Lfo2)||source===S.Spring;
    return <ModSourceButton key={source} label={label} color={sourcePalette[source]} pressed={active} locked={active&&locked}
      title={source<S.Env1?modSourceHelp(source):source===S.KeyTracking?"Follows each note’s tuned pitch before bends and pitch modulation":label}
      count={routeCount(count(id))} editorOpen={editor===id} events={events(id)}
      onSelect={lock=>{
        if(dragged())return;
        if(sourceClickTool(active,lock)==="value"){select(undefined,false);edit(undefined);return;}
        select(id,lock||(locked&&selected!==undefined));
        if(editor!==id)edit(undefined);
      }}
      onEditor={editable?()=>edit(editor===id?undefined:id):undefined}/>;
  });
}
