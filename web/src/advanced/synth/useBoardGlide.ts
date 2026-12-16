import {useEffect, useRef} from 'react';
import type {PhysicalSynthClient} from './client.ts';
import type {MonoConfig} from './mono.ts';

type Board = Pick<PhysicalSynthClient, 'deviceSoundLoad' | 'monoSettings'>;
/** Reads the board's voices and glide and says when they were changed there:
 * since the last look, in the same sound. */
export function boardGlideWatch(board: Board) {
  let seen: string | undefined, sound: number | undefined;
  return async (): Promise<MonoConfig | undefined> => {
    const {revision} = await board.deviceSoundLoad(), mono = await board.monoSettings(), now = JSON.stringify(mono);
    const changed = seen !== undefined && now !== seen && revision === sound;
    seen = now; sound = revision;
    return changed ? mono : undefined;
  };
}
/** Follows voices and glide changed on HexBoard's own Glide page. */
export function useBoardGlide(client: Board | undefined, enabled: boolean, follow: (mono: MonoConfig) => void) {
  const latest = useRef(follow); latest.current = follow;
  useEffect(() => {
    if (!client || !enabled) return;
    const look = boardGlideWatch(client);
    let reading = false, disposed = false;
    const timer = setInterval(() => {
      if (reading || document.hidden) return;
      reading = true;
      void look().then(mono => { if (mono && !disposed) latest.current(mono); }).catch(() => undefined).finally(() => { reading = false; });
    }, 1500);
    return () => { disposed = true; clearInterval(timer); };
  }, [client, enabled]);
}
