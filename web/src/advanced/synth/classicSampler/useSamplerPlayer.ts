import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checksumOf, drumsIn, isKit, type DeskState, type SamplerDesk, type Sound } from "./desk.ts";
import { padOrder } from "./kit.ts";
import { SamplerPlayer } from "./player.ts";

/** ms to hear a sound for. Changes to held notes need more. */
const MOMENT = 900;

/** Plays the open sound, and keeps the player's choices about that. */
export function useSamplerPlayer(desk: SamplerDesk, state: DeskState, sound: Sound | undefined) {
  const [player] = useState(() => new SamplerPlayer((error) => desk.say(error instanceof Error ? error.message : String(error), "error")));
  const [wantsOriginal, setOriginal] = useState(false);
  const [volume, setVolume] = useState(0.6);
  const [hearChanges, setHearChanges] = useState(true);
  const [played, setPlayed] = useState<number>();
  /** ms to play once the sound is ready. */
  const hear = useRef<number>(undefined);
  const { built, file, openId } = state;
  useEffect(() => () => player.close(), [player]);

  // Another sound: silence, and nothing played yet.
  useEffect(() => {
    setPlayed(undefined);
    player.stop();
  }, [player, file, openId]);
  const files = file?.files;
  const original = wantsOriginal && Boolean(files);
  const strengths = sound?.fitted?.result.changes.find((change) => change.code === "strengths");
  // The conversion listened at this strength, so the original has to be compared at the same one.
  const velocity = strengths && !strengths.hardest ? 100 : 127;
  const gain = sound?.fitted?.result.sourceGain ?? 1;
  const kit = sound && isKit(sound);
  useEffect(() => {
    if (!original || !files || openId === undefined || !sound) return;
    player.setOriginal(files, { id: openId, name: sound.title, drums: Boolean(sound.drums), place: sound.place }, velocity, gain);
    player.use(true);
    return () => player.use(false);
  }, [player, original, files, openId, velocity, gain]); // eslint-disable-line react-hooks/exhaustive-deps

  const envelope = sound?.edit.envelopeOverride, settings = sound?.saved?.settings;
  const key = played ?? (kit ? padOrder(drumsIn(sound) ?? []).find(({ kept }) => kept)?.key : 60);
  useEffect(() => {
    if (!built || !sound) return;
    player.load(built.patch, desk.presetOf(sound));
    if (!hear.current || !hearChanges || key === undefined) return;
    const ms = hear.current;
    const timer = setTimeout(() => { hear.current = undefined; player.audition(key, ms); }, 250); // After a slider has come to rest.
    return () => clearTimeout(timer);
  }, [player, desk, built, envelope, settings]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = useCallback((holder: string, pressed: number) => { hear.current = undefined; player.endAudition(); setPlayed(pressed); player.press(holder, pressed); }, [player]);
  const release = useCallback((holder: string) => player.release(holder), [player]);
  const stop = useCallback(() => player.stop(), [player]);
  const checksum = useMemo(() => built && state.board?.playing && checksumOf(built.bytes), [built, state.board?.playing]);
  return {
    original, setOriginal, volume, hearChanges, setHearChanges, played, setPlayed, press, release, stop,
    setVolume: (next: number) => { setVolume(next); player.setVolume(next); },
    boardPlays: Boolean(checksum && checksum === state.board?.playing && !original),
    /** Plays a note when the sound that was just opened is ready, or right now. */
    hearNext: (now = false) => { hear.current = MOMENT; if (now && hearChanges && key !== undefined && built) player.audition(key, MOMENT); },
    /** Plays a note when a change is ready. Changes are to the HexBoard's version, so the keys go back to that. */
    hearChange: (ms = MOMENT) => { hear.current = ms; player.endAudition(); setOriginal(false); },
  };
}
export type Player = ReturnType<typeof useSamplerPlayer>;
