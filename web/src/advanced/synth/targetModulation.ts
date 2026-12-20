import {physicalTargetCount,physicalSourceCount,routeDepth} from './physicalRoutes.ts';
import type {PhysicalPreset} from './schema.ts';

/** Depth from every source onto a parameter, Pitch or Coarse. */
export function targetDepths(preset: PhysicalPreset, id: number): number[] {
  return Array.from({length:physicalSourceCount},(_,s)=>routeDepth(preset,id,s));
}
export function canAssignTarget(preset: PhysicalPreset, id: number, source: number): boolean {
  return Number.isInteger(id)&&id>=0&&id<physicalTargetCount&&Number.isInteger(source)&&source>=0&&source<physicalSourceCount;
}
