import {physicalSourceCount,routeDepth} from './modulationBudget.ts';
import type {PhysicalPreset} from './schema.ts';

export const targetSourceLimit = 4;
/** Depth from every source onto a parameter, or onto Pitch (id 33). */
export function targetDepths(preset: PhysicalPreset, id: number): number[] {
  return Array.from({length:physicalSourceCount},(_,s)=>routeDepth(preset,id,s));
}
export function canAssignTarget(preset: PhysicalPreset, id: number, source: number): boolean {
  return Number.isInteger(id)&&id>=0&&id<=preset.parameters.length&&Number.isInteger(source)&&source>=0&&source<physicalSourceCount;
}
