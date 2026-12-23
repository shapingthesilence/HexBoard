// Which tables and attacks the HexBoard's stored Wavetable sounds use, on both
// media, read from each sound's file without loading it; plus the held sound.
import type {PhysicalSynthClient} from '../client.ts';
import {attackCrc,tableCrc,P} from '../wavetableSchema.ts';
export interface BoardAssetUse {tables:Set<number>;attacks:Set<string>;sounds:number;unreadable:number}
export const attackKey=(crc:number,descriptor:number)=>`${crc>>>0}:${descriptor}`;
const wavetableGroup=3*1024;
export async function boardAssetUse(client:PhysicalSynthClient,progress?:(read:number)=>void):Promise<BoardAssetUse>{
 const use:BoardAssetUse={tables:new Set(),attacks:new Set(),sounds:0,unreadable:0};
 const add=(table:number,frames:number,attack:number)=>{if(table)use.tables.add(table>>>0);if(frames&&attack)use.attacks.add(attackKey(attack,frames));};
 for(const medium of [1,2] as const){
  // A medium the board cannot read (no card) holds no sounds to count.
  try{const state=await client.presetCatalog(0,wavetableGroup,medium);if(state.medium!==medium)continue;}catch{continue;}
  for(const folder of await client.presetFolders()){
   for(let row=0;row<32;++row){
    if(!((folder.mask>>>row)&1))continue;
    try{const s=await client.storedBoardAssets(wavetableGroup+folder.index*32+row,medium);add(s.tableCrc,s.attackFrames,s.attackCrc);++use.sounds;}
    catch{++use.unreadable;}
    progress?.(use.sounds+use.unreadable);
   }
  }
 }
 // The sound being played or edited counts as using its assets too.
 try{const {patch}=await client.readWavetable();add(tableCrc(patch),patch.parameters[P.AttackFrames],attackCrc(patch));}catch{/* Another engine holds the board. */}
 return use;
}
