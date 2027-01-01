export interface MoreRecord {
  /** One character naming what the record holds. */
  label: string;
  version: number;
  /** Bit 0: firmware that does not know this record must refuse the sound. */
  flags?: number;
  body: Uint8Array;
}
/** The header flag that says a sound file has further records. */
export const moreFlag: number;
export const moreMaximumBytes: number;
export const required: number;
export function moreSection(records: MoreRecord[]): Uint8Array;
export function readMoreSection(bytes: Uint8Array): { records: MoreRecord[]; length: number };
interface Grouped {
  choke?: number;
  cutBy?: number;
}
/** The group a region's notes belong to. */
export function groupOf(zone: Grouped): number;
/** The group whose notes silence a region: its own, unless it says otherwise. */
export function cutByOf(zone: Grouped): number;
export function needsGroups(zones: Grouped[]): boolean;
export function groupsRecord(zones: Grouped[]): MoreRecord;
export function applyGroups(zones: Grouped[], record: MoreRecord): boolean;
interface Falling {
  straight?: boolean;
  decay?: number;
  release?: number;
}
export function needsFalls(zones: Falling[]): boolean;
export function fallsRecord(zones: Falling[]): MoreRecord;
/** Marks the regions a falls record names as straight and gives them its times. */
export function applyFalls(zones: Falling[], record: MoreRecord): boolean;
