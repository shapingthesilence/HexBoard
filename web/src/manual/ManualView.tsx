import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CourseMarkdown } from "../learn/CourseMarkdown.tsx";
import type { MidiTransport } from "../midi/types.ts";
import { watchBoard } from "./boardWatch.ts";
import { advance, finished, loadDone, saveDone, startProgress, type LessonProgress } from "./lessonProgress.ts";
import { findLesson, findTopic, manual, manualFigures, referenceTitle, type ManualLesson, type ManualReference } from "./manualData.ts";
import { SimulatedHexBoard } from "./SimulatedHexBoard.tsx";
import { HexBoardSimulator } from "./simulator.ts";
import { describeWhere, type MenuWhere } from "./where.ts";
import "./manual.css";

type Mode = "lessons" | "reference";
const placeKey = "hexboard-sync-manual-place";

function loadPlace(): { mode: Mode; lesson: string; reference: string } {
  const first = manual.chapters[0]?.lessons[0]?.id ?? "";
  try {
    const saved = JSON.parse(localStorage.getItem(placeKey) ?? "null");
    if (saved && (saved.mode === "lessons" || saved.mode === "reference") && findLesson(saved.lesson))
      return { mode: saved.mode, lesson: saved.lesson, reference: typeof saved.reference === "string" ? saved.reference : "Performance" };
  } catch { /* Start at the beginning. */ }
  return { mode: "lessons", lesson: first, reference: "Performance" };
}

// The interactive manual: lessons played on a simulated HexBoard (the real
// firmware's menu, compiled for the browser) or coached on a connected board,
// and a reference of every page.
export function ManualView({ transport, boardConnected }: { transport: MidiTransport; boardConnected: boolean }) {
  const [place, setPlace] = useState(loadPlace);
  const [sim, setSim] = useState<HexBoardSimulator | null>(null);
  const [simError, setSimError] = useState("");
  const [onBoard, setOnBoard] = useState(false);
  const [boardWhere, setBoardWhere] = useState<MenuWhere | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [simWhere, setSimWhere] = useState<MenuWhere | null>(null);
  const [progress, setProgress] = useState<LessonProgress>(startProgress);
  const [done, setDone] = useState(loadDone);
  const [query, setQuery] = useState("");
  const generation = useRef(0);
  const followingNow = useRef(false);

  useEffect(() => { try { localStorage.setItem(placeKey, JSON.stringify(place)); } catch { /* Optional. */ } }, [place]);
  const found = findLesson(place.lesson);
  const lesson = found?.lesson;
  const following = onBoard && boardConnected;
  followingNow.current = following;

  // A fresh simulator at a script's end (a lesson's start, or the steps before a demonstration).
  const restart = useCallback(async (script: string, then?: string) => {
    const mine = ++generation.current;
    try {
      const next = await HexBoardSimulator.create();
      if (mine !== generation.current) return;
      next.fastForward(script);
      if (then) next.play(then);
      // The jump to the new starting point is not a step the player took. On a
      // board, the picture's jumps leave the board's progress alone.
      if (!followingNow.current) setProgress(current => ({ ...current, base: null }));
      setSim(next);
      setSimError("");
    } catch (error) {
      setSimError(`The simulated HexBoard could not start: ${(error as Error).message}`);
    }
  }, []);

  // Opening a lesson starts it again, from its own starting point.
  useEffect(() => {
    setProgress(startProgress());
    if (place.mode === "lessons") void restart(lesson?.start ?? "");
  }, [place.mode, place.lesson, lesson?.start, restart]);

  useEffect(() => {
    if (!following) { setBoardWhere(null); setBoardError(null); return; }
    setProgress(startProgress());
    return watchBoard(transport, setBoardWhere, setBoardError);
  }, [following, transport, place.lesson]);
  useEffect(() => { if (!boardConnected) setOnBoard(false); }, [boardConnected]);

  // Progress follows whichever HexBoard the lesson is on.
  const where = following ? boardWhere : simWhere;
  useEffect(() => {
    if (!lesson || !where || place.mode !== "lessons") return;
    setProgress(current => advance(current, lesson, where, following));
  }, [where, lesson, place.mode, following]);
  useEffect(() => {
    if (lesson && finished(progress, lesson) && !done.has(lesson.id)) {
      const next = new Set(done).add(lesson.id);
      setDone(next); saveDone(next);
    }
  }, [progress, lesson, done]);

  // On a board, the picture keeps up with the steps done there: it shows where
  // the last one led, not the simulator's own place.
  useEffect(() => {
    if (!following || !lesson || place.mode !== "lessons") return;
    void restart(scriptBefore(lesson, progress.step));
  }, [following, lesson, place.mode, progress.step, restart]);

  const showMe = () => {
    if (!lesson) return;
    const step = lesson.steps[progress.step];
    if (!step) return;
    // From where this step begins, so the demonstration always makes sense.
    void restart(scriptBefore(lesson, progress.step), step.show);
  };

  const allLessons = manual.chapters.flatMap(chapter => chapter.lessons);
  const index = allLessons.findIndex(candidate => candidate.id === place.lesson);
  const nextLesson = allLessons[index + 1];

  return <div className="manualWorkspace">
    <aside className="manualSidebar" aria-label="Manual contents">
      <div className="sectionTabs manualModes" role="tablist">
        <button type="button" role="tab" aria-selected={place.mode === "lessons"} onClick={() => setPlace({ ...place, mode: "lessons" })}>Lessons</button>
        <button type="button" role="tab" aria-selected={place.mode === "reference"} onClick={() => setPlace({ ...place, mode: "reference" })}>Reference</button>
      </div>
      {place.mode === "lessons"
        ? manual.chapters.map(chapter => <section key={chapter.id} className="manualChapter">
          <h3>{chapter.title}</h3>
          <p>{chapter.summary}</p>
          <ol>{chapter.lessons.map(item => <li key={item.id}>
            <button type="button" aria-current={item.id === place.lesson ? "page" : undefined} onClick={() => setPlace({ ...place, lesson: item.id })}>
              <span className="manualTick" aria-label={done.has(item.id) ? "Done" : undefined}>{done.has(item.id) ? "✓" : ""}</span>{item.title}
            </button></li>)}</ol>
        </section>)
        : <ReferenceIndex query={query} onQuery={setQuery} selected={place.reference} onSelect={key => setPlace({ ...place, reference: key })} />}
      <p className="manualVersion">Written for HexBoard Advanced firmware {manual.firmware}.</p>
    </aside>

    <section className="manualStage">
      {boardConnected && place.mode === "lessons" && <div className="manualFollow">
        <label><input type="checkbox" checked={onBoard} onChange={event => setOnBoard(event.target.checked)} /> Follow along on my HexBoard</label>
        {following && <span className="manualBoardPlace" role="status">{boardError ?? (boardWhere ? `Your HexBoard: ${describeWhere(boardWhere)}` : "Asking your HexBoard where it is…")}</span>}
      </div>}
      {following && <p className="manualNote">Do each step on your HexBoard. The picture below moves on as you finish each step and shows where it leads, with example sounds and settings in place of yours. Show me plays the step on the picture.</p>}
      {simError ? <p className="manualError" role="alert">{simError}</p>
        : <SimulatedHexBoard sim={sim} onWhere={setSimWhere} dimmed={following} />}
    </section>

    <article className="manualText">
      {place.mode === "lessons" && lesson && found
        ? <LessonPanel chapter={found.chapter.title} lesson={lesson} progress={progress} following={following}
            onShow={showMe} onRestart={() => { setProgress(startProgress()); void restart(lesson.start); }}
            onNext={nextLesson ? () => setPlace({ ...place, lesson: nextLesson.id }) : undefined} />
        : <ReferenceEntry entryKey={place.reference} onShow={path => void restart("", path)} />}
    </article>
  </div>;
}

// The gestures that bring a fresh simulator to where a lesson's step begins.
function scriptBefore(lesson: ManualLesson, step: number): string {
  return [lesson.start, ...lesson.steps.slice(0, step).map(s => s.show)].filter(Boolean).join("; ");
}

function LessonPanel({ chapter, lesson, progress, following, onShow, onRestart, onNext }:
  { chapter: string; lesson: ManualLesson; progress: LessonProgress; following: boolean; onShow: () => void; onRestart: () => void; onNext?: () => void }) {
  const complete = finished(progress, lesson);
  return <>
    <p className="eyebrow">{chapter}</p>
    <h2>{lesson.title}</h2>
    {following && lesson.begin && <p className="manualBegin"><strong>Before you start:</strong> {lesson.begin}</p>}
    <CourseMarkdown source={lesson.text} figures={manualFigures} />
    {lesson.more && <TopicButton id={lesson.more} />}
    {lesson.steps.length > 0 && <ol className="manualSteps">
      {lesson.steps.map((step, i) => {
        const state = i < progress.step ? "done" : i === progress.step ? "current" : "later";
        return <li key={i} data-state={state} aria-current={state === "current" ? "step" : undefined}>
          <span className="manualStepMark" aria-hidden="true">{state === "done" ? "✓" : i + 1}</span>
          <div>
            <p>{step.do}</p>
            {state === "current" && step.hint && <p className="manualHint">{step.hint}</p>}
            {state === "done" && step.then && progress.justDone === i && <p className="manualThen">{step.then}</p>}
          </div>
        </li>;
      })}
    </ol>}
    <div className="manualActions">
      {!complete && lesson.steps.length > 0 && <button type="button" className="primary" onClick={onShow}>Show me</button>}
      {complete && lesson.steps.length > 0 && <p className="manualComplete" role="status">Well done: that is the whole lesson.</p>}
      {lesson.steps.length > 0 && <button type="button" onClick={onRestart}>Start over</button>}
      {onNext && <button type="button" className={complete || !lesson.steps.length ? "primary" : undefined} onClick={onNext}>Next lesson</button>}
    </div>
  </>;
}

function entryFor(key: string): ManualReference | undefined { return manual.reference.find(entry => entry.keys.includes(key)); }

function ReferenceIndex({ query, onQuery, selected, onSelect }: { query: string; onQuery: (q: string) => void; selected: string; onSelect: (key: string) => void }) {
  const groups = useMemo(() => {
    const words = query.trim().toLowerCase();
    const pages = manual.outline.filter(page => {
      if (!words) return true;
      const entry = entryFor(page.key);
      const text = [referenceTitle(page.key), entry?.text ?? "", ...Object.entries(entry?.rows ?? {}).flat()].join(" ").toLowerCase();
      return text.includes(words);
    });
    return [
      { title: "Menu", pages: pages.filter(page => !page.key.startsWith("Sound editor")) },
      { title: "Sound editor", pages: pages.filter(page => page.key.startsWith("Sound editor")) },
    ].filter(group => group.pages.length);
  }, [query]);
  return <>
    <input type="search" className="manualSearch" placeholder="Search the reference" value={query} onChange={event => onQuery(event.target.value)} aria-label="Search the reference" />
    {groups.map(group => <section key={group.title} className="manualChapter">
      <h3>{group.title}</h3>
      <ol>{group.pages.map(page => <li key={page.key}>
        <button type="button" aria-current={page.key === selected ? "page" : undefined} onClick={() => onSelect(page.key)}>{referenceTitle(page.key)}</button>
      </li>)}</ol>
    </section>)}
    {!groups.length && <p className="manualNote">Nothing matches “{query}”.</p>}
  </>;
}

function ReferenceEntry({ entryKey, onShow }: { entryKey: string; onShow: (path: string) => void }) {
  const page = manual.outline.find(candidate => candidate.key === entryKey);
  const entry = entryFor(entryKey);
  if (!page || !entry) return <p>Choose a page from the list.</p>;
  const rows = page.kind === "page" ? page.rows.filter(row => row.label) : [];
  return <>
    <p className="eyebrow">{entryKey.startsWith("Sound editor") ? "Sound editor" : "Menu"}</p>
    <h2>{referenceTitle(entryKey)}</h2>
    <CourseMarkdown source={entry.text} />
    {entry.more && <TopicButton id={entry.more} />}
    {page.path && <p className="manualPath"><strong>How to get there:</strong> {describePath(page.path)}</p>}
    <div className="manualActions"><button type="button" className="primary" onClick={() => onShow(page.path || "wait 300")}>Show me</button></div>
    {rows.length > 0 && <dl className="manualRows">
      {rows.map(row => <div key={row.label}><dt>{row.label}{row.opens ? " ›" : ""}</dt><dd>{entry.rows[row.label]}</dd></div>)}
    </dl>}
    {page.moves && <dl className="manualRows">
      {page.moves.map(move => <div key={move.gesture}><dt>{describePath(move.gesture)}</dt><dd>{referenceTitle(move.opens)}</dd></div>)}
    </dl>}
  </>;
}

// Further reading a lesson or reference page offers: a button that opens the topic over the page.
export function TopicButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const topic = findTopic(id);
  if (!topic) return null;
  return <>
    <button type="button" className="manualMore" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span className="manualMoreIcon" aria-hidden="true">i</span>{topic.title}
    </button>
    {open && <TopicDialog title={topic.title} text={topic.text} onClose={() => setOpen(false)} />}
  </>;
}

function TopicDialog({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const focus = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => focus?.focus();
  }, []);
  // Escape, Close or a click outside the panel closes it, as does anything else that closes the dialog.
  return <dialog ref={dialog} className="manualTopic" aria-labelledby="manualTopicTitle" onClose={onClose}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === dialog.current) onClose(); }}>
    <header><h2 id="manualTopicTitle">{title}</h2><button type="button" onClick={onClose}>Close</button></header>
    <CourseMarkdown source={text} figures={manualFigures} />
  </dialog>;
}

// "hold; push synth; flick down; flick right" → "Hold the stick button, push toward Synth, flick down, flick right."
export function describePath(path: string): string {
  const words = path.split(";").map(step => step.trim()).filter(Boolean).map(step => {
    const [verb, arg] = step.split(/\s+/);
    const name = (arg ?? "").replace(/^\w/, c => c.toUpperCase()).replace(/^Fx$/, "FX");
    if (verb === "hold") return "hold the stick button";
    if (verb === "click") return "click the stick";
    if (verb === "push") return `push toward ${name}`;
    if (verb === "flick") return `flick ${arg}`;
    return step;
  });
  const merged: string[] = [];
  for (const word of words) {
    const last = merged[merged.length - 1], repeat = last?.match(/^(.*) ×(\d+)$/);
    if (repeat && repeat[1] === word) merged[merged.length - 1] = `${word} ×${Number(repeat[2]) + 1}`;
    else if (last === word) merged[merged.length - 1] = `${word} ×2`;
    else merged.push(word);
  }
  const text = merged.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) + "." : "";
}
