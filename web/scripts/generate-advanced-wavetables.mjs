import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {wavetableSources,buildWaveformSourceMap} from './factory-wavetable-sources.mjs';
import {prepareTable,decodeTable,tableFormat,validateAsset} from '../src/advanced/synth/wavetable/prepare.mjs';
import {assetId} from '../src/advanced/synth/assets/identity.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),output=resolve(root,'web/public/advanced-wavetables');await mkdir(output,{recursive:true});
function anchorWav(frames){const size=512,out=new Uint8Array(44+frames.length*size*4),v=new DataView(out.buffer),text=(at,s)=>[...s].forEach((c,i)=>out[at+i]=c.charCodeAt(0));text(0,'RIFF');v.setUint32(4,out.length-8,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,3,true);v.setUint16(22,1,true);v.setUint32(24,44100,true);v.setUint32(28,176400,true);v.setUint16(32,4,true);v.setUint16(34,32,true);text(36,'data');v.setUint32(40,out.length-44,true);for(let f=0;f<frames.length;f++)for(let i=0;i<size;i++)v.setFloat32(44+(f*size+i)*4,(frames[f][i]-128)/128,true);return out;}
const source=await readFile(resolve(root,'src/firmware/synth/BuiltinWavetables.cpp'),'utf8'),anchors=buildWaveformSourceMap(source,wavetableSources),rows=[];
async function add(name,bytes,path,group='HexBoard Classic',options={},sourcePrecision){const prepared=prepareTable(bytes,options),decoded=decodeTable(bytes,options),slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');await writeFile(resolve(output,slug+'.hwt'),prepared.bytes);await writeFile(resolve(output,slug+'.wav'),bytes);rows.push({id:assetId('table',tableFormat,prepared.bytes),name,group,crc:prepared.crc,file:slug,source:path,sourceSha256:createHash('sha256').update(bytes).digest('hex'),sourcePrecision:sourcePrecision??'original WAV',sourceFrames:decoded.frames,sourceFrameSize:decoded.frameSize,options});}
for(const d of wavetableSources){if(d.name==='Basic Shapes')continue;if(d.kind==='wav')await add(d.name,new Uint8Array(await readFile(resolve(root,d.path))),d.path);else await add(d.name,anchorWav(d.waveforms.map(w=>anchors.get(w))),'src/firmware/synth/BuiltinWavetables.cpp','HexBoard Classic',{frameSize:512},'8-bit original anchor samples; blended before final quantization');}
await add('NotPiano',new Uint8Array(await readFile(resolve(root,'src/Default Wavetables/NotPiano.wav'))),'src/Default Wavetables/NotPiano.wav');
// Tables that arrived with the default presets: each source WAV is kept beside its prepared asset.
for(const t of JSON.parse(await readFile(resolve(root,'web/scripts/preset-wavetables.json'),'utf8')))await add(t.name,new Uint8Array(await readFile(resolve(root,t.path))),t.path,t.group,t.options);
// Tables that arrived prepared, without their source WAV: kept as they are, so
// they cannot be prepared again or have their import settings edited.
for(const t of JSON.parse(await readFile(resolve(root,'web/scripts/prepared-wavetables.json'),'utf8'))){const bytes=new Uint8Array(await readFile(resolve(root,t.file))),crc=validateAsset(bytes);if(crc===undefined)throw Error(`${t.file} is not a prepared table.`);rows.push({id:assetId('table',tableFormat,bytes),name:t.name,group:t.group,crc,file:t.file.replace(/^.*\//,'').replace(/\.hwt$/,''),source:null,sourcePrecision:'prepared table as its author made it; no source WAV',options:{}});}
rows.sort((a,b)=>a.group.localeCompare(b.group)||a.name.localeCompare(b.name));await writeFile(resolve(root,'web/src/advanced/synth/wavetable/factory.json'),JSON.stringify(rows,null,2)+'\n');console.log(`Prepared ${rows.length} Advanced default tables from original Classic sources.`);
