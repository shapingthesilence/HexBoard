/** Where the sounds that Previous, Next and Shuffle move through are kept. */
export type SoundList='browser'|'device'|'factory';
export type StepWay='previous'|'next'|'shuffle';
export const soundListName:Record<SoundList,string>={browser:'the Browser Library',device:'the HexBoard Library',factory:'the factory presets'};

/** The lists to step through, best first: the one the sound was loaded from,
 * else one that holds it, else whatever there is to play. */
export function stepLists(link:{list?:SoundList;browser?:string;device?:unknown},has:{browser:boolean;device:boolean}):SoundList[]{
 const holds:(SoundList|undefined|false)[]=[link.list,!!link.device&&'device',!!link.browser&&'browser','device','browser','factory'];
 return [...new Set(holds.filter((l):l is SoundList=>!!l&&(l==='factory'||has[l])))];
}

/** Where a step lands, or undefined with nowhere else to go. Previous and Next
 * wrap round; from a sound that is not in the list they enter at the end or
 * the start. Shuffle plays every sound once before it repeats one: `heard`
 * keeps what it has played. */
export function stepIndex(keys:readonly string[],at:number,way:StepWay,heard:Set<string>,random=Math.random):number|undefined{
 const n=keys.length;
 if(!n||(n===1&&at===0))return undefined;
 if(way==='next')return (at+1)%n;
 if(way==='previous')return at<=0?n-1:at-1;
 if(at>=0)heard.add(keys[at]);
 const fresh=()=>keys.flatMap((key,i)=>i!==at&&!heard.has(key)?[i]:[]);
 let left=fresh();
 if(!left.length){heard.clear();left=fresh();}
 const to=left[Math.min(left.length-1,Math.floor(random()*left.length))];
 heard.add(keys[to]);
 return to;
}
