import {soundListName,type SoundList,type StepWay} from './soundStepper.ts';

const glyphs:Record<StepWay,string>={
 previous:'M3.5 10 8 5.5l4.5 4.5',
 next:'M3.5 6 8 10.5 12.5 6',
 shuffle:'M1.5 11.5h2c3.5 0 4.5-7 8-7h3M12 2l2.5 2.5L12 7M1.5 4.5h2c1.2 0 2 .8 2.7 1.9M9 9.8c.7 1 1.5 1.7 2.5 1.7h3M12 9l2.5 2.5L12 14',
};

/** Load a neighbouring or random sound without opening the library. */
export function SoundStepper({list,loaded,disabled,busy,onStep}:{list:SoundList;/** The sound a step just opened, for screen readers. */loaded:string;disabled?:boolean;busy?:boolean;onStep:(way:StepWay)=>void}){
 const where=soundListName[list];
 const button=(way:StepWay,label:string,title:string)=><button type="button" aria-label={label} title={title} disabled={disabled} onClick={()=>onStep(way)}>
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={glyphs[way]}/></svg>
 </button>;
 return <div className="editorBarGroup" role="group" aria-label="Browse sounds" aria-busy={busy||undefined}>
  <span className="visuallyHidden" role="status">{loaded&&`Loaded ${loaded}`}</span>
  {button('previous','Previous sound',`Previous sound in ${where}`)}
  {button('next','Next sound',`Next sound in ${where}`)}
  {button('shuffle','Shuffle sounds',`Shuffle: load another sound from ${where}`)}
 </div>;
}
