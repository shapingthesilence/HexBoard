import {physicalSourceCount,routeDepth} from './modulationBudget.ts';
import type {PhysicalPreset} from './schema.ts';

export const targetSourceLimit = 4;
/** Depth from every source onto a parameter, or onto Pitch (id 33). */
export function targetDepths(preset: PhysicalPreset, id: number): number[] {
  return Array.from({length:physicalSourceCount},(_,s)=>routeDepth(preset,id,s));
}
export function canAssignTarget(preset: PhysicalPreset, id: number, source: number): boolean {
  const depths = targetDepths(preset, id);
  return depths[source] !== 0 || depths.filter(Boolean).length < targetSourceLimit;
}
