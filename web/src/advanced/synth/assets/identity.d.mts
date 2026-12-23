export const AssetKind:{table:1;attack:2};
export function sha256(...parts:Uint8Array[]):Uint8Array;
export function assetId(kind:'table'|'attack',descriptor:number,payload:Uint8Array):string;
export function isAssetId(value:unknown):value is string;
export function pcmBytes(frames:readonly number[]):Uint8Array;
export function pcmFrames(bytes:Uint8Array):number[];
