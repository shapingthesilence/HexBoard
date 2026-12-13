export interface JiSettings {movement:number;drift:number;leader:number;purity:number;glideMs:number|null;purityRoutes:number[];glideRoutes:number[];shareComma:boolean}
export const jiBytesLength:number;
export const jiSources:number;
export function defaultJi():JiSettings;
export function validateJi(value:unknown):JiSettings;
export function encodeJi(value:JiSettings):Uint8Array;
export function decodeJi(bytes:Uint8Array):JiSettings;
export function sameJi(a:JiSettings,b:JiSettings):boolean;
export function storedJi(value?:unknown):JiSettings|undefined;
