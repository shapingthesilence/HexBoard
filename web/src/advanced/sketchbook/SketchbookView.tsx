import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MidiTransport } from "../../midi/types.ts";
import { ideaToMidi, midiFileName } from "./midiExport.ts";
import { OLED_FONT } from "./oledFont.ts";
import { SketchbookClient, type SketchEvent, type SketchIdea, type SketchStatus } from "./protocol.ts";
import {
  DEFAULT_ADJECTIVES, DEFAULT_NOUNS, MAX_LETTERS, MAX_NAME, MAX_WORDS,
  addWords, sameLists, sampleNames, sortWords, validName
} from "./words.ts";
import "./sketchbook.css";

// Engine colours from the board's menus (RGB565), by instrument number.
const engineColors: Record<number, number> = { 2: 0x6f34, 3: 0x6f34, 4: 0xfd68, 5: 0x4e9f, 6: 0xfbb5, 7: 0xb57f };
export function rgb565(value: number): string {
  const r = Math.round((value >> 11 & 31) * 255 / 31), g = Math.round((value >> 5 & 63) * 255 / 63), b = Math.round((value & 31) * 255 / 31);
  return `rgb(${r}, ${g}, ${b})`;
}
const engineColor = (instrument: number) => rgb565(engineColors[instrument] ?? 0xf738);
const PAPER = "rgb(244, 228, 193)";

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
interface RollNote { start: number; end: number; pitch: number; velocity: number }
export function rollNotes(events: readonly SketchEvent[], durationMs: number): RollNote[] {
  const notes: RollNote[] = [];
  const open = new Map<number, RollNote[]>();
  for (const e of events) {
    if (e.kind === "on") {
      const note = { start: e.timeMs, end: durationMs, pitch: e.value / 512, velocity: e.velocity };
      notes.push(note);
      open.set(e.key, [...(open.get(e.key) ?? []), note]);
    } else if (e.kind === "off") {
      for (const note of open.get(e.key) ?? []) note.end = e.timeMs;
      open.delete(e.key);
    }
  }
  return notes;
}

function Roll({ events, idea, playheadMs }: { events?: SketchEvent[]; idea: SketchIdea; playheadMs?: number }) {
  const notes = useMemo(() => events ? rollNotes(events, idea.durationMs) : [], [events, idea.durationMs]);
  const W = 240, H = 44, duration = Math.max(1, idea.durationMs);
  let lo = Infinity, hi = -Infinity;
  for (const n of notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
  if (hi - lo < 12) { const mid = (hi + lo) / 2; lo = mid - 6; hi = mid + 6; }
  const color = engineColor(idea.instrument);
  return (
    <svg className="sketchRoll" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={events ? `${notes.length} notes over ${formatDuration(idea.durationMs)}` : "Loading notes"}>
      {notes.map((n, i) => {
        const x = 4 + n.start / duration * (W - 8), w = Math.max(2, (n.end - n.start) / duration * (W - 8));
        const y = 4 + (1 - (n.pitch - lo) / (hi - lo)) * (H - 11);
        return <rect key={i} x={x} y={y} width={w} height={3} rx={1} fill={color} opacity={0.45 + 0.55 * n.velocity / 127} />;
      })}
      {playheadMs !== undefined && <line x1={4 + playheadMs / duration * (W - 8)} x2={4 + playheadMs / duration * (W - 8)} y1={0} y2={H} stroke={PAPER} strokeWidth={1.5} />}
    </svg>
  );
}

/** The board's Kept card for a name: brackets, then the name at double size. */
function CardPreview({ name }: { name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.fillStyle = "#000"; context.fillRect(0, 0, 128, 48);
    const put = (x: number, y: number, w: number, h: number, color: string) => { context.fillStyle = color; context.fillRect(x, y, w, h); };
    const bracket = "rgb(196, 183, 155)";
    for (const [x, y, dx, dy] of [[4, 3, 1, 1], [123, 3, -1, 1], [4, 44, 1, -1], [123, 44, -1, -1]]) {
      put(Math.min(x, x + dx * 6), y, 7, 1, bracket);
      put(x, Math.min(y, y + dy * 6), 1, 7, bracket);
    }
    const big = (y: number, text: string, color: string) => {
      const x0 = (128 - (text.length * 12 - 2)) >> 1;
      for (let n = 0; n < text.length; n += 1) {
        const code = text.charCodeAt(n) & 127;
        for (let i = 0; i < 5; i += 1) {
          const column = OLED_FONT[code * 5 + i];
          for (let j = 0; j < 8; j += 1) if (column >> j & 1) put(x0 + (n * 6 + i) * 2, y + j * 2, 2, 2, color);
        }
      }
    };
    const space = name.indexOf(" ");
    big(7, space < 0 ? name : name.slice(0, space), PAPER);
    if (space >= 0) big(25, name.slice(space + 1), "#fff");
  }, [name]);
  return <canvas ref={canvas} className="sketchCardPreview" width={128} height={48} role="img" aria-label={`${name} as it appears on the HexBoard`} />;
}

type ListKey = "adjectives" | "nouns";
const listLabel: Record<ListKey, string> = { adjectives: "Adjectives", nouns: "Nouns" };

function WordEditor({ list, words, fresh, onChange, onFocusWord }: {
  list: ListKey; words: string[]; fresh: Set<string>;
  onChange: (words: string[], added: string[]) => void; onFocusWord: (word: string) => void;
}) {
  const [input, setInput] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const label = listLabel[list];
  const add = () => {
    if (!input.trim()) { setErrors(["Type a word first. You can paste several, separated by commas."]); return; }
    const result = addWords(words, input, label);
    setInput(result.refused.join(", "));
    setErrors(result.errors.length > 2 ? [...result.errors.slice(0, 2), `And ${result.errors.length - 2} more.`] : result.errors);
    if (result.added.length) { onChange(sortWords(result.words), result.added); onFocusWord(result.added[result.added.length - 1]); }
  };
  return (
    <div className="sketchWords">
      <div className="sketchWordsHeading">
        <h4 id={`sketch-${list}`}>{label}</h4>
        <span className="muted">{words.length} of {MAX_WORDS}</span>
      </div>
      <div className="sketchWordInput">
        <input
          aria-labelledby={`sketch-${list}`} aria-describedby={`sketch-${list}-errors`} value={input} placeholder={list === "adjectives" ? "Add adjectives" : "Add nouns"}
          onChange={event => { setInput(event.target.value); setErrors([]); }}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); add(); } }}
        />
        <button type="button" onClick={add}>Add</button>
      </div>
      <p className="sketchErrors" id={`sketch-${list}-errors`} role="alert">{errors.join(" ")}</p>
      {words.length > 0 && words.length < 9 && <p className="sketchHint">With fewer than 9 words, back-to-back ideas will share words.</p>}
      <ul className="sketchChips" aria-label={label}>
        {words.map(word => (
          <li key={word} className={fresh.has(`${list}:${word}`) ? "fresh" : undefined}>
            <button type="button" className="sketchChipWord" onClick={() => onFocusWord(word)} title={`Preview ${word}`}>{word}</button>
            <button type="button" className="sketchChipRemove" aria-label={`Remove ${word}`} onClick={() => onChange(words.filter(w => w !== word), [])}>×</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function IdeaRow({ idea, events, status, others, client, onChanged, onError }: {
  idea: SketchIdea; events?: SketchEvent[]; status: SketchStatus | null; others: SketchIdea[];
  client: SketchbookClient; onChanged: () => void; onError: (message: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(idea.name);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const playing = !!status?.playing && status.playingId === idea.id;
  const nameError = !validName(name) ? `Use letters, digits and single spaces, up to ${MAX_NAME} characters, starting with a letter.`
    : others.some(o => o.id !== idea.id && o.name.toLowerCase() === name.toLowerCase()) ? "Another idea has this name." : "";
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try { await work(); onChanged(); } catch (error) { onError((error as Error).message); } finally { setBusy(false); }
  };
  const exportMidi = () => act(async () => {
    const list = events ?? await client.events(idea.id);
    const url = URL.createObjectURL(new Blob([ideaToMidi(list, idea.name, idea.durationMs)], { type: "audio/midi" }));
    const link = document.createElement("a");
    link.href = url; link.download = midiFileName(idea.name); link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return (
    <li className="sketchIdea">
      <div className="sketchIdeaRoll"><Roll events={events} idea={idea} playheadMs={playing ? status?.positionMs : undefined} /></div>
      <div className="sketchIdeaText">
        {renaming ? (
          <form className="sketchRename" onSubmit={event => { event.preventDefault(); if (!nameError) act(async () => { await client.rename(idea.id, name.trim()); setRenaming(false); }); }}>
            <input aria-label={`New name for ${idea.name}`} value={name} maxLength={MAX_NAME} autoFocus onChange={event => setName(event.target.value)} aria-invalid={!!nameError} aria-describedby={`rename-${idea.id}`} />
            <button type="submit" className="primary" disabled={!!nameError || busy}>Save</button>
            <button type="button" onClick={() => { setRenaming(false); setName(idea.name); }}>Cancel</button>
            <span className="sketchErrors" id={`rename-${idea.id}`}>{nameError}</span>
          </form>
        ) : (
          <strong className="sketchIdeaName">{idea.name}{idea.pending && <span className="sketchBadge" title="Kept on the board; it writes to storage when you stop playing.">Saving</span>}</strong>
        )}
        <span className="muted"><span className="sketchSound" style={{ color: engineColor(idea.instrument) }}>{idea.sound || "Sound"}</span> · {idea.tuning || "Tuning"} · {formatDuration(idea.durationMs)}</span>
      </div>
      <div className="sketchIdeaActions">
        {confirmDelete ? (
          <>
            <span>Delete {idea.name}?</span>
            <button type="button" className="danger" disabled={busy} onClick={() => act(() => client.remove(idea.id))}>Delete</button>
            <button type="button" onClick={() => setConfirmDelete(false)}>Keep</button>
          </>
        ) : (
          <>
            <button type="button" className={playing ? "active" : undefined} disabled={busy} onClick={() => act(() => playing ? client.stop() : client.play(idea.id))}>{playing ? "Stop" : "Play on HexBoard"}</button>
            <button type="button" disabled={busy || renaming} onClick={() => { setName(idea.name); setRenaming(true); }}>Rename</button>
            <button type="button" disabled={busy} onClick={exportMidi}>Export MIDI</button>
            <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete</button>
          </>
        )}
      </div>
    </li>
  );
}

export function SketchbookView({ transport }: { transport: MidiTransport }) {
  const client = useMemo(() => new SketchbookClient(transport), [transport]);
  const [status, setStatus] = useState<SketchStatus | null>(null);
  const [ideas, setIdeas] = useState<SketchIdea[] | null>(null);
  const [events, setEvents] = useState<Record<string, SketchEvent[]>>({});
  const [message, setMessage] = useState("");
  const [lists, setLists] = useState<{ adjectives: string[]; nouns: string[] } | null>(null);
  const [saved, setSaved] = useState<{ adjectives: string[]; nouns: string[] } | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [focusWord, setFocusWord] = useState<{ list: ListKey; word: string } | null>(null);
  const [shuffle, setShuffle] = useState(0);
  const [saving, setSaving] = useState(false);
  const loading = useRef(new Set<string>());
  const ideasRef = useRef<SketchIdea[] | null>(null);
  ideasRef.current = ideas;

  const reload = useCallback(async () => {
    const next = await client.status();
    setStatus(next);
    const current = ideasRef.current;
    if (next.ready && (!current || current.length !== next.count || current.some(i => i.pending))) setIdeas(await client.ideas());
    return next;
  }, [client]);
  useEffect(() => {
    let stopped = false, timer = 0;
    const tick = async () => {
      try { const next = await reload(); if (!stopped) setMessage(m => m.startsWith("The HexBoard did not") ? "" : m); timer = window.setTimeout(tick, next.playing ? 200 : next.ready ? 2000 : 500); }
      catch (error) { if (!stopped) { setMessage((error as Error).message); timer = window.setTimeout(tick, 4000); } }
    };
    tick();
    (async () => {
      try {
        const adjectives = await client.words(0), nouns = await client.words(1);
        if (stopped) return;
        setLists({ adjectives, nouns }); setSaved({ adjectives, nouns });
      } catch (error) { if (!stopped) setMessage((error as Error).message); }
    })();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [client, reload]);
  // Notes for each idea's roll, one idea at a time.
  useEffect(() => {
    if (!ideas) return;
    const missing = ideas.find(i => !events[`${i.id}:${i.serial}`] && !loading.current.has(`${i.id}:${i.serial}`));
    if (!missing) return;
    const key = `${missing.id}:${missing.serial}`;
    loading.current.add(key);
    client.events(missing.id).then(list => setEvents(e => ({ ...e, [key]: list })), () => undefined).finally(() => loading.current.delete(key));
  }, [ideas, events, client]);

  const refresh = () => { reload().catch(error => setMessage((error as Error).message)); };
  const changeList = (list: ListKey) => (words: string[], added: string[]) => {
    setLists(current => current && { ...current, [list]: words });
    if (added.length) setFresh(current => new Set([...current, ...added.map(w => `${list}:${w}`)]));
  };
  const dirty = !!lists && !!saved && (!sameLists(lists.adjectives, saved.adjectives) || !sameLists(lists.nouns, saved.nouns));
  const samples = useMemo(() => lists ? sampleNames(lists.adjectives, lists.nouns, 4) : [], [lists, shuffle]);
  const preview = focusWord && lists
    ? (focusWord.list === "adjectives" ? `${focusWord.word} ${samples[0]?.split(" ")[1] ?? lists.nouns[0] ?? ""}` : `${samples[0]?.split(" ")[0] ?? lists.adjectives[0] ?? ""} ${focusWord.word}`).trim()
    : samples[0] ?? "";
  const save = async () => {
    if (!lists) return;
    if (!lists.adjectives.length || !lists.nouns.length) { setMessage("Add at least one word to each list before saving."); return; }
    setSaving(true);
    try {
      await client.saveWords(lists.adjectives, lists.nouns);
      setSaved(lists); setFresh(new Set()); setMessage("Saved the word lists on your HexBoard.");
      refresh();
    } catch (error) { setMessage((error as Error).message); } finally { setSaving(false); }
  };

  return (
    <section className="sketchbookPage">
      <div className="workspaceHeading">
        <h2>Sketchbook</h2>
        <span className="muted">
          {status ? `${status.count} of ${status.max} ideas · ${status.freeKiB.toLocaleString()} KiB free` : "Connecting…"}
        </span>
      </div>
      {message && <p className="status" role="status">{message}</p>}
      <div className="panel sketchPanel">
        <h3>Ideas</h3>
        {!status?.ready || !ideas ? <p className="muted">Reading ideas…</p>
          : !ideas.length ? <p className="emptyListItem">No ideas yet. Play something on your HexBoard, then double-click the stick on the Performance page to keep it.</p>
          : (
            <ul className="sketchIdeas">
              {ideas.map(idea => (
                <IdeaRow key={`${idea.id}:${idea.serial}`} idea={idea} events={events[`${idea.id}:${idea.serial}`]} status={status} others={ideas}
                  client={client} onChanged={refresh} onError={setMessage} />
              ))}
            </ul>
          )}
      </div>
      <div className="panel sketchPanel">
        <div className="sketchWordsTitle">
          <h3>Name words</h3>
          {lists && <span className="muted">{(lists.adjectives.length * lists.nouns.length).toLocaleString()} possible names</span>}
        </div>
        <p className="muted">New ideas get one adjective and one noun from these lists. Words are letters only, up to {MAX_LETTERS} each, so names fit the screen. Editing the lists never renames ideas you have already kept.</p>
        {!lists ? <p className="muted">Reading word lists…</p> : (
          <>
            <div className="sketchWordLists">
              <WordEditor list="adjectives" words={lists.adjectives} fresh={fresh} onChange={changeList("adjectives")} onFocusWord={word => setFocusWord({ list: "adjectives", word })} />
              <WordEditor list="nouns" words={lists.nouns} fresh={fresh} onChange={changeList("nouns")} onFocusWord={word => setFocusWord({ list: "nouns", word })} />
            </div>
            <div className="sketchPreview">
              {preview ? <CardPreview name={preview} /> : <div className="sketchCardPreview" />}
              <div>
                <span className="muted">Next names could be</span>
                <ul className="sketchSamples">{samples.length ? samples.map(name => <li key={name}>{name}</li>) : <li className="muted">Add a word to each list.</li>}</ul>
                <button type="button" onClick={() => { setFocusWord(null); setShuffle(s => s + 1); }}>Shuffle</button>
              </div>
            </div>
            <div className="sketchSave">
              <span className={dirty ? "sketchDirty" : "muted"}>{dirty ? "Unsaved changes" : "Saved on your HexBoard"}</span>
              <button type="button" onClick={() => { setLists({ adjectives: [...DEFAULT_ADJECTIVES], nouns: [...DEFAULT_NOUNS] }); setFresh(new Set()); setFocusWord(null); }}>Restore defaults</button>
              {dirty && <button type="button" onClick={() => { setLists(saved); setFresh(new Set()); setFocusWord(null); }}>Revert</button>}
              <button type="button" className="primary" disabled={!dirty || saving} onClick={save}>{saving ? "Saving…" : "Save to HexBoard"}</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
