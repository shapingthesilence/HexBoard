// Threshold Strike (0) and Fixed Velocity (4) are the engines players choose;
// names and menu descriptions come from the synth's Velocity menu (synth/schema.ts).
export const engineDescriptions={
 0:'Velocity comes from the average speed between Start and End. Notes sustain until Release; pressure stays available.',
 4:'Every note starts at the fixed velocity when the key reaches Trigger, then pressure shapes it while held. Set pressure in the Pressure step.'
};
export function engineMeasurement(event){
 if(!event?.engine)return event?`${((event.speed??0)/1000).toFixed(2)} mm/s average`:'';
 return `fixed velocity ${event.velocity}`;
}
