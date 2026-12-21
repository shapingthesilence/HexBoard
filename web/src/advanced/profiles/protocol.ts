import type { MidiTransport } from "../../midi/types.ts";
import { ErrorCode, MessageType } from "../../protocol/index.ts";
import { BoardRequests } from "../boardRequests.ts";

// Profile requests (HexBoard Advanced docs/web-control-protocol.md#profiles).
export const ProfileOp = { Status: 0, Read: 1, Rename: 2 } as const;
export const MAX_PROFILE_NAME = 16;
/** current: the profile last loaded or saved on the board, from 1; 0 none. */
export interface ProfileStatus { count: number; current: number; revision: number }
export interface Profile { index: number; used: boolean; name: string; sound: string; tuning: string; layout: string; scale: string }

export function decodeProfileStatus(p: ArrayLike<number>): ProfileStatus {
  if (p.length !== 7 || p[0] !== ProfileOp.Status) throw new Error("Invalid profile status");
  return { count: p[1], current: p[2], revision: [3, 4, 5, 6].reduce((value, at) => value * 128 + p[at], 0) };
}
export function decodeProfile(p: ArrayLike<number>): Profile {
  if (p.length < 8) throw new Error("Invalid profile");
  let at = 3;
  const text = () => {
    const end = at + 1 + p[at];
    if (!(end <= p.length)) throw new Error("Invalid profile");
    let out = "";
    for (let i = at + 1; i < end; i += 1) out += String.fromCharCode(p[i]);
    at = end;
    return out;
  };
  const profile = { index: p[1], used: p[2] === 1, name: text(), sound: text(), tuning: text(), layout: text(), scale: text() };
  if (at !== p.length) throw new Error("Invalid profile");
  return profile;
}
export function profileNameError(name: string): string {
  return /^[!-~]([ -~]*[!-~])?$/.test(name) && name.length <= MAX_PROFILE_NAME ? ""
    : `Use up to ${MAX_PROFILE_NAME} plain letters, digits and symbols, with no space at either end.`;
}
const errorText: Record<number, string> = {
  [ErrorCode.Busy]: "The HexBoard is busy with other storage work. Try again in a moment.",
  [ErrorCode.ObjectMissing]: "That profile is no longer on the HexBoard.",
  [ErrorCode.ValidationFailed]: "The HexBoard refused this name.",
  [ErrorCode.UnknownMessage]: "This HexBoard firmware has no profiles. Update it to use this tab."
};
export class ProfilesClient extends BoardRequests {
  constructor(transport: MidiTransport) {
    super(transport, MessageType.ProfileRequest, MessageType.ProfileResponse, code => new Error(errorText[code] ?? `The HexBoard refused this request (error ${code}).`));
  }
  async status(): Promise<ProfileStatus> { return decodeProfileStatus(await this.request([ProfileOp.Status])); }
  async all(count: number): Promise<Profile[]> {
    const profiles: Profile[] = [];
    for (let index = 0; index < count; index += 1) profiles.push(decodeProfile(await this.request([ProfileOp.Read, index])));
    return profiles;
  }
  async rename(index: number, name: string): Promise<Profile> {
    const error = profileNameError(name);
    if (error) throw new Error(error);
    return decodeProfile(await this.request([ProfileOp.Rename, index, name.length, ...Array.from(name, c => c.charCodeAt(0))], 8000));
  }
}
