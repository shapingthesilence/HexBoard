import type {Patch} from './prepare.mjs';
export function playbackLimits(patch:Patch):{voices:number;tails:number};
export function resourceSummary(patch:Patch):{voices:number;tails:number;pcm:number;stereo:boolean;streaming:boolean;readers:number;room:boolean};
