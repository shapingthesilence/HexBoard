import { useEffect, useMemo, useRef, useState } from "react";
import type { Sound } from "./desk.ts";
import { isKit } from "./desk.ts";
import { useOneTabStop } from "./oneTabStop.ts";
import { listNote } from "./words.ts";

/** What a player should know about a sound before opening it. */
function noteOf(sound: Sound): string | undefined {
  if (sound.problem) return "Can't be used";
  if (sound.fitting && !sound.fitted) return "Fitting…";
  if (sound.fitted?.result.silent) return "No sound";
  return listNote(sound.fitted?.result.changes ?? [], isKit(sound));
}

interface SoundListProps {
  name: string;
  sounds: readonly Sound[];
  openId?: number;
  disabled: boolean;
  onOpen(id: number): void;
  onTick(ids: number[], ticked: boolean): void;
}

/** All sounds of the file: a click opens one, and a tick marks it for sending. */
export function SoundList({ name, sounds, openId, disabled, onOpen, onTick }: SoundListProps) {
  const [search, setSearch] = useState("");
  const rows = useRef<HTMLUListElement>(null);
  const shown = useMemo(() => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return sounds.filter(({ title, edit }) => words.every((word) => `${title} ${edit.name}`.toLowerCase().includes(word)));
  }, [sounds, search]);
  // A sound opened from elsewhere may be far down the list. Only the list scrolls, not the page.
  useEffect(() => {
    const list = rows.current, row = list?.querySelector<HTMLElement>("[data-open]");
    if (!list || !row) return;
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top - list.clientHeight / 2;
  }, [openId]);
  const ids = shown.map(({ id }) => id);
  const allTicked = shown.length > 0 && shown.every(({ ticked }) => ticked);
  const stop = useOneTabStop(ids, openId);
  return <section className="cs-list" aria-label={`Sounds in ${name}`}>
    <header><h3>{name}</h3><span>{sounds.length} {sounds.length === 1 ? "sound" : "sounds"}</span></header>
    {sounds.length > 7 && <input type="search" aria-label="Find a sound" placeholder="Find a sound…" value={search} onChange={(event) => setSearch(event.target.value)}/>}
    <ul ref={rows} onKeyDown={stop.onKeyDown}>
      {shown.map((sound) => {
        const note = noteOf(sound);
        return <li key={sound.id} data-entry={sound.id} onFocus={stop.onFocus(sound.id)} data-open={sound.id === openId || undefined}>
          <label className="cs-box"><input type="checkbox" aria-label={`Send ${sound.edit.name}`} title="Tick to send several sounds together" checked={sound.ticked} disabled={disabled}
            tabIndex={stop.tabIndex(sound.id)} onChange={(event) => onTick([sound.id], event.target.checked)}/></label>
          <button type="button" aria-current={sound.id === openId || undefined} tabIndex={stop.tabIndex(sound.id)} onClick={() => onOpen(sound.id)}>
            <span>{sound.edit.name}</span>{note && <small>{note}</small>}{sound.link && !sound.unsent && <small title="Sent to your HexBoard">Sent</small>}
          </button>
        </li>;
      })}
    </ul>
    {!shown.length && <p className="panel-note">No sound has that name.</p>}
    {shown.length > 1 && <div className="cs-tick"><label className="cs-check"><input type="checkbox" checked={allTicked} disabled={disabled} onChange={(event) => onTick(ids, event.target.checked)}/>
      Tick {search ? `these ${shown.length}` : "all"}</label>
      {!sounds.some(({ ticked }) => ticked) && <p className="panel-note">Tick sounds to send several at once.</p>}</div>}
  </section>;
}
