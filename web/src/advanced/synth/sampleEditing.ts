export const sampleRate=16000,maxSampleFrames=64000;
export function prepareSamplePCM(input:Float32Array,normalize=true,fadeInMs=2,fadeOutMs=2):number[]{
 return preparePcmChannels([input],sampleRate,normalize,fadeInMs,fadeOutMs);
}

// Remove DC per channel and use one gain and one fade envelope for the clip.
export function preparePcmChannels(channels:readonly Float32Array[],rate:number,normalize=true,fadeInMs=2,fadeOutMs=2):number[]{
 if(![fadeInMs,fadeOutMs].every(v=>Number.isFinite(v)&&v>=0))throw Error('Fade times must be zero or positive.');
 const length=channels[0]?.length??0;
 if(!length||length>maxSampleFrames||channels.some(c=>c.length!==length||c.some(v=>!Number.isFinite(v))))throw Error('Trim to 4 seconds or less.');
 const means=channels.map(c=>c.reduce((a,b)=>a+b,0)/length);
 let peak=0;
 for(let ch=0;ch<channels.length;++ch)for(const v of channels[ch])peak=Math.max(peak,Math.abs(v-means[ch]));
 if(peak<.00001)throw Error('This selection is silent. Choose another region.');
 const gain=normalize?.85/peak:Math.min(1,.98/peak);
 const fadeIn=Math.min(length-1,Math.round(fadeInMs*rate/1000)),fadeOut=Math.min(length-1,Math.round(fadeOutMs*rate/1000));
 const pcm=new Array<number>(length*channels.length);
 for(let i=0;i<length;++i){
  const fade=Math.min(1,fadeIn?i/fadeIn:1,fadeOut?(length-1-i)/fadeOut:1);
  for(let ch=0;ch<channels.length;++ch){
   const v=(channels[ch][i]-means[ch])*gain*fade;
   pcm[i*channels.length+ch]=Math.round(Math.max(-1,Math.min(.999969,v))*32768)||0;
  }
 }
 return pcm;
}
export function waveformPath(samples:ArrayLike<number>,width=560,height=100){
 const points=280,result:string[]=[];for(let x=0;x<points;++x){const begin=Math.floor(x*samples.length/points),end=Math.max(begin+1,Math.floor((x+1)*samples.length/points));let lo=0,hi=0;for(let i=begin;i<Math.min(end,samples.length);++i){lo=Math.min(lo,samples[i]);hi=Math.max(hi,samples[i]);}result.push(`M${(x*width/(points-1)).toFixed(1)},${(height/2-lo*height*.45).toFixed(1)}V${(height/2-hi*height*.45).toFixed(1)}`);}return result.join('');
}

export function fadeEnvelopePath(start:number,end:number,duration:number,fadeInMs:number,fadeOutMs:number){
 if(!duration||end<=start)return '';
 const length=end-start,fi=Math.min(length,fadeInMs/1000),fo=Math.min(length,fadeOutMs/1000);
 const times=[0,fi,length-fo,length];if(fi+fo>length)times.push(length*fi/(fi+fo));
 return [...new Set(times)].sort((a,b)=>a-b).map((t,i)=>{const level=Math.min(1,fi?t/fi:1,fo?(length-t)/fo:1);return `${i?'L':'M'}${((start+t)/duration*560).toFixed(1)},${(92-84*level).toFixed(1)}`;}).join('');
}

// UI positions are seconds in the original recording; wire positions are PCM
// frames relative to the trimmed selection. End is exclusive.
export function sampleLoopFromSelection(mode:0|1|2,trimStart:number,loopStart:number,loopEnd:number,crossfadeMs:number,frames:number){
 if(!mode)return {mode:0 as const,start:0,end:0,crossfade:0};
 if(![trimStart,loopStart,loopEnd,crossfadeMs].every(Number.isFinite)||crossfadeMs<0)throw Error('Invalid loop region.');
 const start=Math.max(0,Math.min(frames,Math.round((loopStart-trimStart)*sampleRate))),end=Math.max(0,Math.min(frames,Math.round((loopEnd-trimStart)*sampleRate)));
 if(end-start<160)throw Error('Choose a loop of at least 10 ms.');
 let crossfade=Math.min(3200,Math.floor((end-start)/2),Math.round(crossfadeMs*sampleRate/1000));if(crossfade===1)crossfade=2;
 return {mode,start,end,crossfade};
}

// Shared PCM identity for both sample-attack instruments.
export function sampleChecksum(frames:readonly number[]){let crc=0xffffffff;for(const v of frames)for(const byte of [v&255,(v>>8)&255]){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
