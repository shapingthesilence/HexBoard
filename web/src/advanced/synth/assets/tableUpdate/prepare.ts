// Development only (the table update): prepares a WAV in the importer's worker
// so the page keeps drawing; where workers are unavailable (tests), in place.
import {prepareTable,type TableOptions} from '../../wavetable/prepare.mjs';
export function prepareOffThread(bytes:Uint8Array,options:TableOptions):Promise<Uint8Array>{
 if(typeof Worker==='undefined')return Promise.resolve(prepareTable(bytes,options).bytes);
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('../../wavetable/prepare.worker.ts',import.meta.url),{type:'module'});
  worker.onmessage=({data})=>{worker.terminate();if(data.error)reject(Error(data.error));else resolve(data.result.bytes);};
  worker.onerror=()=>{worker.terminate();reject(Error('Could not prepare the table. Try a smaller WAV file.'));};
  worker.postMessage({id:1,bytes:bytes.slice(),options});
 });
}
