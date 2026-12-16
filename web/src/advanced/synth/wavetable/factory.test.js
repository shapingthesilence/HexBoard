import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {factoryTables} from './factory.ts';
import {validateAsset,decodeTable,assetBytes} from './prepare.mjs';
describe('Classic defaults from retained masters',()=>{
 it('ships the named table collection',()=>{expect(factoryTables).toHaveLength(17);expect(new Set(factoryTables.map(t=>t.id)).size).toBe(17);expect(new Set(factoryTables.map(t=>t.crc)).size).toBe(17);expect(factoryTables.filter(t=>t.group==='Matthew Parker').map(t=>t.name).sort()).toEqual(['AdventureTime Tri','Bob The Ripper','CrushGtr','Cruzty Saw Lead','Idiomas','MultiplicationStation2','ObjektBell','PWM Squine','Sine2SquareMorph','ThornDream']);expect(factoryTables.filter(t=>t.group==='HexBoard Classic').map(t=>t.name).sort()).toEqual(['Classic','GlassyBells','HarshDigitalBois','NotPiano','RoundThe808','RustyBlade','Vowels'].sort());});
 // Tables that arrived prepared have no source WAV: only their integrity is checked.
 for(const t of factoryTables.filter(t=>!t.source))it(`checks ${t.name} prepared integrity (no source WAV)`,()=>{const prepared=new Uint8Array(readFileSync(`public/advanced-wavetables/${t.file}.hwt`));expect(prepared.length).toBe(assetBytes);expect(validateAsset(prepared)).toBe(t.crc);expect(()=>readFileSync(`public/advanced-wavetables/${t.file}.wav`)).toThrow();});
 for(const t of factoryTables.filter(t=>t.source))it(`checks ${t.name} source fidelity and prepared integrity`,()=>{const source=new Uint8Array(readFileSync(`public/advanced-wavetables/${t.file}.wav`)),prepared=new Uint8Array(readFileSync(`public/advanced-wavetables/${t.file}.hwt`));expect(createHash('sha256').update(source).digest('hex')).toBe(t.sourceSha256);if(t.source.endsWith('.wav'))expect(source).toEqual(new Uint8Array(readFileSync(`../${t.source}`)));expect(prepared.length).toBe(assetBytes);expect(validateAsset(prepared)).toBe(t.crc);const decoded=decodeTable(source,t.options);expect(decoded.frames).toBe(t.sourceFrames);expect(decoded.frameSize).toBe(t.sourceFrameSize);},30000); // The larger sources take seconds to decode when the whole suite runs.
});
