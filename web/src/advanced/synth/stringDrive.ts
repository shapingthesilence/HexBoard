// Bridge saturation of the Advanced Physical Strings loop, mirroring
// HexBoard_Advanced physical_model.cpp (saturateWave and its per-block
// thresholds). UI-only: it draws pictures and never feeds DSP or the transport.

export type DriveCharacter = 0 | 1 | 2; // Warm, Edge, Fold

/** Drive knob (0..1) to the wet blend the engine uses. */
export const driveWet = (drive: number) => drive * drive;

/** Above 75% Drive the thresholds shrink by up to 20%, so the upper quarter bites harder. */
export function driveScale(drive: number) {
  return 1 - .2 * Math.max(0, Math.min(1, (driveWet(drive) - .5625) / .4375));
}

/** All three shapes are bounded by this output level; quieter signal passes almost clean. */
export const driveCeiling = (drive: number) => .25 * driveScale(drive);

/** The saturated shape alone, before blending with the dry loop signal. */
export function saturate(value: number, character: DriveCharacter, scale: number) {
  const edge = .25 * scale;
  if (character === 1) return Math.max(-edge, Math.min(edge, value));
  if (character === 2) {
    const magnitude = Math.min(Math.abs(value), .75 * scale), folded = edge - Math.abs(magnitude - edge);
    return value < 0 ? -folded : folded;
  }
  const x = Math.max(-.375 * scale, Math.min(.375 * scale, value)), cubic = (64 / 27) / (scale * scale);
  return x - cubic * x * x * x;
}

/** One pass through the bridge: the dry loop signal blended toward its saturated shape. */
export function stringDrive(value: number, drive: number, character: DriveCharacter) {
  const wet = driveWet(drive);
  return wet ? value + wet * (saturate(value, character, driveScale(drive)) - value) : value;
}

export const driveCharacter = (normalized: number) => Math.round(normalized * 2) as DriveCharacter;

export const locations = ['Original','Bridge','Pickup'];
export const shapes = ['Warm','Edge','Fold','Bias','Octave','Fuzz'];
export const driveWords = [0,32768,65535,...Array.from({length:9},(_,i)=>0xd501+i)];
export function driveModel(word:number) {
  const value=Math.round(word);
  return value>=0xd501 && value<=0xd509 ? value-0xd501+3 : Math.round(value*2/65535);
}
export const driveLocation=(model:number)=>Math.min(2,Math.floor(model/3));
export const driveShape=(model:number)=>model-driveLocation(model)*3;
export const driveName=(model:number)=>locations[driveLocation(model)]+' · '+shapes[driveShape(model)];

// Representative steady-cycle response. Use a unit peak for the linked pickup
// follower. The two DC-blocked shapes subtract their cycle mean in the plot.
function pickup(x:number,d:number,model:number){
  switch(model){
    case 6:return .68*saturate(x*(1+2*d),0,4);
    case 7:return .52*saturate(x*(1+5*d),1,4);
    case 8:return .95*saturate(x*(1+2*d),2,4);
    case 9:return x<0 ? .23*saturate(6*x,0,4):1.45*x;
    case 10:return 2*Math.abs(x);
    default:return Math.sign(x)*Math.max(0,Math.min(.72,(Math.abs(x)-.22)*6));
  }
}
export function response(model:number,d:number,reference=1){
  if(!d)return (x:number)=>x;
  if(model<3)return (x:number)=>stringDrive(x*reference,d,model as DriveCharacter)/reference;
  if(model<6){
    // Display the effect of 100 ms of bridge losses at A3.
    const loss=2*d+14*d*d, wet=loss/(220+.5*loss), scale=4*(.6-.48*d);
    return (x:number)=>{
      for(let i=0;i<22;i++)x+=wet*(saturate(x,(model-3) as DriveCharacter,scale)-x);
      return x;
    };
  }
  let dc=0;
  if(model===9||model===10)for(let i=0;i<128;i++)dc+=pickup(Math.sin(i*Math.PI/64),d,model)/128;
  return (x:number)=>x+d*(Math.max(-1,Math.min(1,pickup(x,d,model)-dc))-x);
}
const cycle=Array.from({length:128},(_,i)=>i*Math.PI/64);
const basis=Array.from({length:12},(_,i)=>cycle.map(t=>[Math.cos((i+1)*t),Math.sin((i+1)*t)]));
export function harmonics(shape:(x:number)=>number){
  const wave=cycle.map(t=>shape(Math.sin(t)));
  return basis.map(pair=>{
    let a=0,b=0;
    for(let j=0;j<128;j++){a+=wave[j]*pair[j][0];b+=wave[j]*pair[j][1];}
    return Math.hypot(a,b)/64;
  });
}
