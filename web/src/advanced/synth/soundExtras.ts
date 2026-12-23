import {validatePerformance,type PerformanceConfig} from './performanceSchema.ts';
import {storedJi,type JiSettings} from './jiSettings.mjs';
import {offeredVelocityEngine,type PhysicalVelocityEngine} from './schema.ts';
/** What a stored sound carries besides its engine's settings: its arpeggiator
 * and tempo (with the steps and LFOs that follow the tempo), its velocity
 * engine and its Dynamic JI. Read apart from the library so the factory sounds,
 * which the library itself starts from, keep them too. */
export interface SoundExtras {performance?:PerformanceConfig;velocityEngine?:PhysicalVelocityEngine;/** Absent at the defaults. */dynamicJi?:JiSettings}
export function storedExtras(value:unknown):SoundExtras{
 const data=value as {performance?:unknown;velocityEngine?:unknown;dynamicJi?:unknown}|undefined,velocity=data?.velocityEngine;
 return {
  performance:data?.performance===undefined?undefined:validatePerformance(data.performance),
  velocityEngine:typeof velocity==='number'&&Number.isInteger(velocity)&&velocity>=0&&velocity<=4?offeredVelocityEngine(velocity):undefined,
  dynamicJi:storedJi(data?.dynamicJi),
 };
}
