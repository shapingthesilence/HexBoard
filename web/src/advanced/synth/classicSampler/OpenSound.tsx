import { useMemo, useRef, type ChangeEvent } from "react";
import { EditorBarField } from "../../../components/EditorBar.tsx";
import { FolderField } from "../../../components/FolderField.tsx";
import { clampUtf8Bytes, deviceFolderMaxBytes, rootFolderPath } from "../../../catalogs/deviceFolder.ts";
import { HEXBOARD_PRESET_NAME_MAX_BYTES } from "../../../catalogs/hexboardPresetCapacity.ts";
import type { SourceFile } from "../sampler/classic/openFiles.ts";
import { chosenFiles, ORIGINAL_FILES } from "./chosenFiles.ts";
import { basePatch, canRefit, drumsIn, folderOf, isKit, sampleBytes, updatedSound, type DeskState, type SamplerDesk, type Sound } from "./desk.ts";
import { DrumList } from "./DrumList.tsx";
import type { Edit } from "./edits.ts";
import { FixNote } from "./FixNote.tsx";
import { compactLimits } from "../sampler/compact.mjs";
import { fadeInMs } from "../sampler/classic/shape.mjs";
import { folderLabel } from "./sendPlan.ts";
import { ShapeControls } from "./ShapeControls.tsx";
import { SteadyButton } from "./SteadyButton.tsx";
import type { Player } from "./useSamplerPlayer.ts";
import { changeText, folderText } from "./words.ts";

interface OpenSoundProps {
  desk: SamplerDesk; state: DeskState; sound: Sound; player: Player; connected: boolean; problem?: string;
  onOpenOriginal(files: readonly SourceFile[]): void;
  /** Detailed editing was just closed. */
  wasDetailed: boolean;
  onDetailed(): void;
}
/** ms to hear a change for, or undefined when a moment is enough. */
function hearingTime({ fit, settings }: Edit, tag: string): number | undefined {
  if (tag === "held" && fit.sustain) return 3000;
  if (tag === "attack") return fadeInMs(settings.attack) + 900;
  return (tag === "held" || tag === "fade") && settings.fade ? Math.min(4000, 1000 * settings.fade + 500) : undefined;
}
/** The open sound: its name, sending it, what the conversion did to it, and all that can be changed. */
export function OpenSound({ desk, state, sound, player, connected, problem, wasDetailed, onOpenOriginal, onDetailed }: OpenSoundProps) {
  const { edit, fitted } = sound;
  const drums = drumsIn(sound);
  const kit = isKit(sound);
  const base = basePatch(sound);
  const refit = canRefit(state, sound);
  const silent = Boolean(fitted?.result.silent);
  const updated = updatedSound(state, sound);
  const change = (next: Partial<Edit> & { folder?: string }, tag: string) => {
    if (tag !== "name" && tag !== "folder") player.hearChange(hearingTime({ ...edit, ...next }, tag));
    desk.change(next, tag);
  };
  const folder = folderOf(state, sound);
  const folders = useMemo(() => [...new Set([folder, ...(state.board?.library ?? []).map(({ folder }) => folder)])]
    .filter((path) => path !== rootFolderPath).sort((a, b) => a.localeCompare(b)), [state.board?.library, folder]);
  const waiting = connected && !desk.pool && !state.built;
  const ready = Boolean(state.built) && !silent && !state.sending && state.opening === undefined && state.original !== "opening";
  const drumName = drums && ((key: number) => drums.find((drum) => drum.key === key)?.name);
  // Undo in the note panel takes back fixes only.
  const fixedLast = sound.history.undo.at(-1)?.tag === "fix";

  return <div className="cs-sound">
    <div className="cs-identity">
      <EditorBarField label="Name" grow><input value={edit.name} maxLength={HEXBOARD_PRESET_NAME_MAX_BYTES} spellCheck={false} onChange={(event) => change({ name: clampUtf8Bytes(event.target.value, HEXBOARD_PRESET_NAME_MAX_BYTES) }, "name")}/></EditorBarField>
      <EditorBarField label="Folder"><FolderField value={folder} folders={folders} folderLabel={folderLabel} unfiled={rootFolderPath} maxLength={deviceFolderMaxBytes} onChange={(folder) => change({ folder }, "folder")}/></EditorBarField>
      <SteadyButton className="primary" off={!connected || !ready} onClick={() => void desk.sendOpen()}>{updated ? "Update on HexBoard" : "Send to HexBoard"}</SteadyButton>
      {updated && <SteadyButton off={!ready} onClick={() => void desk.sendOpen({ asNew: true })}>Send as a new sound</SteadyButton>}
      <SteadyButton off={!state.built || silent} title="Keep it as a .hexsound file, to open here again or share" onClick={() => void saveFile(desk)}>Save file</SteadyButton>
    </div>
    <div className="cs-state">
      <Memory state={state} pool={desk.pool}/>
      <p className="panel-note">{problem ?? (!connected ? `Connect your HexBoard to send this sound. Save file keeps it until then.${refit ? madeFor(desk.pool) : ""}`
        : updated ? `Replaces “${updated.name}” in ${folderText(updated.folder)}, and keeps its other settings.` : "")}</p>
      <p role="status" className="cs-updating">{waiting ? "Waiting for your HexBoard…" : sound.fitting ? (state.built ? "Updating… You can keep playing." : "Fitting it to your HexBoard…") : ""}</p>
    </div>
    {sound.problem && <p role="alert" className="cs-problem">{sound.problem} <button type="button" onClick={() => desk.open(sound.id)}>Try again</button></p>}
    {silent && <p role="alert" className="cs-problem">This sound is silent. Its recordings have nothing to hear, so there is nothing to send.</p>}
    {edit.hand && state.buildProblem && <p role="alert" className="cs-problem">{state.buildProblem}</p>}
    <OriginalNote desk={desk} state={state} sound={sound} onOpenOriginal={onOpenOriginal}/>
    {fitted && !silent && !edit.hand && <Changes sound={sound} kit={kit}/>}

    {base && !silent && <fieldset className="cs-plain" disabled={state.original === "opening" || (sound.stored === undefined && !fitted)}>
      {drums && <DrumList drums={drums} fit={edit.fit} refit={refit} onPress={(key) => player.press(`drum ${key}`, key)} onRelease={(key) => player.release(`drum ${key}`)}
        onChange={(next) => change({ fit: { ...edit.fit, drums: next } }, `drums ${next?.length}`)}/>}
      <ShapeControls edit={edit} base={base} changes={fitted?.result.changes ?? []} kit={kit} refit={refit} values={sound.saved?.settings.values} onChange={change}
        onReset={() => { player.hearChange(); desk.resetControls(); }}/>
      <FixNote edit={edit} base={base} built={state.built?.patch} played={player.played} drumName={drumName} canUndo={fixedLast}
        onUndo={() => { player.hearChange(); desk.step("undo"); }} onChange={(fixes) => change({ fixes }, "fix")}/>
      <div className="cs-detailed">
        <button type="button" autoFocus={wasDetailed} disabled={!state.built} onClick={onDetailed}>Detailed editing…</button>
        <p className="panel-note">{edit.hand ? "Your detailed edits are in this sound, so Keep sounding, Main notes and other choices about the original are off."
          : "Edit its recordings, loops and key ranges one by one."}</p>
        {edit.hand && state.file?.files && <button type="button" onClick={() => { player.hearChange(); desk.startOver(); }}>Start over from the original</button>}
      </div>
    </fieldset>}
  </div>;
}

/** What a sound is made for while no HexBoard is connected. */
const madeFor = (pool?: number) => pool === compactLimits.pcmBytes
  ? " It is made small enough for any HexBoard Classic, and is fitted again for yours when you connect it."
  : " It is made for the HexBoard you connected last.";

async function saveFile(desk: SamplerDesk) {
  const file = await desk.saveFile();
  if (!file) return;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([file.bytes as BlobPart]));
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  desk.say(`Saved as ${file.name}.`, "done");
}

function Memory({ state, pool }: { state: DeskState; pool?: number }) {
  if (!state.built || !pool) return null;
  const used = Math.min(100, Math.max(1, Math.round((100 * sampleBytes(state.built)) / pool)));
  return <div className="cs-memory" title="Every sound has this much room of its own. Long or bright sounds need more.">
    <span role="meter" aria-label="Memory used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={used}><i style={{ width: `${used}%` }}/></span>
    <span>Uses {used}% of the room for one sound</span>
  </div>;
}

function Changes({ sound, kit }: { sound: Sound; kit: boolean }) {
  const texts = sound.fitted!.result.changes.map((change) => changeText(change, kit, sound.edit));
  if (!texts.length) return <p className="cs-hint">Nothing had to change to fit.</p>;
  // What is lost most comes first, and is shown without asking.
  const sorted = [...texts.filter(({ loss }) => loss), ...texts.filter(({ loss }) => !loss)];
  return <details className="cs-changes" open={texts.some(({ loss }) => loss)}><summary>What changed to fit · {texts.length}</summary>
    <ul>{sorted.map(({ text, loss }) => <li key={text} data-loss={loss || undefined}>{text}</li>)}</ul></details>;
}

/** Where a sound of the HexBoard was opened from, when that limits what can be done. */
function OriginalNote({ desk, state, sound, onOpenOriginal }: { desk: SamplerDesk; state: DeskState; sound: Sound; onOpenOriginal(files: readonly SourceFile[]): void }) {
  const input = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  if (state.original === "here") return null;
  if (state.original === "opening") return <p className="cs-original" role="status">Opening its original recordings…</p>;
  const kept = desk.keptFiles;
  const busy = state.opening !== undefined || Boolean(state.sending);
  const choose = (event: ChangeEvent<HTMLInputElement>) => { onOpenOriginal(chosenFiles(event.target.files)); event.target.value = ""; };
  const tooLarge = sound.edit.hand ? undefined : state.buildProblem;
  const text = tooLarge ?? (state.original === "changed" ? "This sound was changed somewhere else since you sent it, so you see your HexBoard's version."
    : kept ? "Opened from your HexBoard. Its original file could not be read this time."
    : sound.link ? "Opened from your HexBoard. This browser doesn't have the original file, so lost detail can't come back."
    : "Opened from a sound file, which has no original recordings in it.");
  return <div className="cs-original"><p role={tooLarge ? "alert" : undefined}>{text}</p>
    <button type="button" disabled={busy} onClick={() => { if (kept) onOpenOriginal(kept); else input.current?.click(); }}>Open the original file</button>
    {!kept && <button type="button" disabled={busy} onClick={() => folder.current?.click()}>SFZ folder…</button>}
    <input ref={input} type="file" multiple hidden accept={ORIGINAL_FILES} aria-label="Original file" onChange={choose}/>
    <input ref={folder} type="file" multiple hidden {...{ webkitdirectory: "" }} aria-label="Original SFZ folder" onChange={choose}/>
  </div>;
}
