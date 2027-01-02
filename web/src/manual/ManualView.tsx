import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CourseMarkdown } from "../learn/CourseMarkdown.tsx";
import type { MidiTransport } from "../midi/types.ts";
import { findLesson, kitLoaders, kitProducts, type KitSimulator, type ManualKit, type ManualKitId, type ManualLesson, type ManualReference, type ManualTopic } from "./kit.ts";
import { advance, finished, loadDone, saveDone, startProgress, type LessonProgress } from "./lessonProgress.ts";
import "./manual.css";

type Mode = "lessons" | "reference";
interface Place { mode: Mode; lesson: string; reference: string }
const kitKey = "hexboard-sync-manual-board";
// The Advanced manual came first and keeps the plain key.
const placeKey = (kit: ManualKitId) => kit === "advanced" ? "hexboard-sync-manual-place" : `hexboard-sync-manual-place-${kit}`;

function loadKitChoice(): ManualKitId {
  try { if (localStorage.getItem(kitKey) === "advanced") return "advanced"; } catch { /* Start with the HexBoard. */ }
  return "hexboard";
}

function loadPlace(kit: ManualKit): Place {
  const first = kit.content.chapters[0]?.lessons[0]?.id ?? "";
  try {
    const saved = JSON.parse(localStorage.getItem(placeKey(kit.id)) ?? "null");
    if (saved && (saved.mode === "lessons" || saved.mode === "reference") && findLesson(kit.content, saved.lesson))
      return { mode: saved.mode, lesson: saved.lesson, reference: typeof saved.reference === "string" ? saved.reference : kit.firstReference };
  } catch { /* Start at the beginning. */ }
  return { mode: "lessons", lesson: first, reference: kit.firstReference };
}

// The Manual tab: one HexBoard model's manual at a time. A connected board
// chooses its own; with none connected the reader chooses.
export function ManualView({ transport, connectedBoard }: { transport: MidiTransport; connectedBoard: ManualKitId | null }) {
  const [choice, setChoice] = useState<ManualKitId>(loadKitChoice);
  const [kit, setKit] = useState<ManualKit | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { if (connectedBoard) setChoice(connectedBoard); }, [connectedBoard]);
  useEffect(() => {
    let current = true;
    setKit(null);
    kitLoaders[choice]().then(loaded => { if (current) { setKit(loaded); setError(""); } },
      reason => { if (current) setError(`The ${kitProducts[choice]} manual could not be loaded: ${(reason as Error).message}`); });
    try { localStorage.setItem(kitKey, choice); } catch { /* Optional. */ }
    return () => { current = false; };
  }, [choice]);
  const chooser = <div className="sectionTabs manualModes manualBoards" role="tablist" aria-label="Which HexBoard">
    {(Object.keys(kitProducts) as ManualKitId[]).map(id =>
      <button key={id} type="button" role="tab" aria-selected={id === choice} onClick={() => setChoice(id)}>{kitProducts[id]}</button>)}
  </div>;
  if (error) return <div className="manualWorkspace"><aside className="manualSidebar">{chooser}</aside><p className="manualError" role="alert">{error}</p></div>;
  if (!kit || kit.id !== choice) return <div className="manualWorkspace"><aside className="manualSidebar">{chooser}</aside><p className="manualNote">Opening the {kitProducts[choice]} manual…</p></div>;
  return <ManualPages key={kit.id} kit={kit} chooser={chooser} transport={transport} boardConnected={connectedBoard === kit.id} />;
}

// One model's manual: lessons played on a simulated HexBoard (the real
// firmware, compiled for the browser) or coached on a connected board, and a
// reference of every page.
function ManualPages({ kit, chooser, transport, boardConnected }: { kit: ManualKit; chooser: ReactNode; transport: MidiTransport; boardConnected: boolean }) {
  const { content } = kit;
  const [place, setPlace] = useState(() => loadPlace(kit));
  const [sim, setSim] = useState<KitSimulator | null>(null);
  const [simError, setSimError] = useState("");
  const [onBoard, setOnBoard] = useState(false);
  const [boardWhere, setBoardWhere] = useState<unknown>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [simWhere, setSimWhere] = useState<unknown>(null);
  const [progress, setProgress] = useState<LessonProgress>(startProgress);
  const [done, setDone] = useState(() => loadDone(kit.id));
  const [query, setQuery] = useState("");
  const generation = useRef(0);
  const followingNow = useRef(false);

  useEffect(() => { try { localStorage.setItem(placeKey(kit.id), JSON.stringify(place)); } catch { /* Optional. */ } }, [place, kit.id]);
  const found = findLesson(content, place.lesson);
  const lesson = found?.lesson;
  const following = onBoard && boardConnected;
  followingNow.current = following;

  // A fresh simulator at a script's end (a lesson's start, or the steps before a demonstration).
  const restart = useCallback(async (script: string, then?: string) => {
    const mine = ++generation.current;
    try {
      const next = await kit.createSimulator();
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
  }, [kit]);

  // Opening a lesson starts it again, from its own starting point. The
  // reference keeps the board it has, or starts one where the board starts.
  const hasBoard = useRef(false);
  hasBoard.current = sim !== null;
  useEffect(() => {
    setProgress(startProgress());
    if (place.mode === "lessons") void restart(lesson?.start ?? "");
    else if (!hasBoard.current) void restart("");
  }, [place.mode, place.lesson, lesson?.start, restart]);

  useEffect(() => {
    if (!following) { setBoardWhere(null); setBoardError(null); return; }
    setProgress(startProgress());
    return kit.watchBoard(transport, setBoardWhere, setBoardError);
  }, [following, transport, place.lesson, kit]);
  useEffect(() => { if (!boardConnected) setOnBoard(false); }, [boardConnected]);

  // Progress follows whichever HexBoard the lesson is on.
  const where = following ? boardWhere : simWhere;
  useEffect(() => {
    if (!lesson || !where || place.mode !== "lessons") return;
    setProgress(current => advance(current, lesson, where, kit.matches, following));
  }, [where, lesson, place.mode, following, kit]);
  useEffect(() => {
    if (lesson && finished(progress, lesson) && !done.has(lesson.id)) {
      const next = new Set(done).add(lesson.id);
      setDone(next); saveDone(next, kit.id);
    }
  }, [progress, lesson, done, kit.id]);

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

  const allLessons = content.chapters.flatMap(chapter => chapter.lessons);
  const index = allLessons.findIndex(candidate => candidate.id === place.lesson);
  const nextLesson = allLessons[index + 1];
  const Board = kit.Board;

  return <div className="manualWorkspace" data-kit={kit.id}>
    <aside className="manualSidebar" aria-label="Manual contents">
      {chooser}
      <div className="sectionTabs manualModes" role="tablist">
        <button type="button" role="tab" aria-selected={place.mode === "lessons"} onClick={() => setPlace({ ...place, mode: "lessons" })}>Lessons</button>
        <button type="button" role="tab" aria-selected={place.mode === "reference"} onClick={() => setPlace({ ...place, mode: "reference" })}>Reference</button>
      </div>
      {place.mode === "lessons"
        ? content.chapters.map(chapter => <section key={chapter.id} className="manualChapter">
          <h3>{chapter.title}</h3>
          <p>{chapter.summary}</p>
          <ol>{chapter.lessons.map(item => <li key={item.id}>
            <button type="button" aria-current={item.id === place.lesson ? "page" : undefined} onClick={() => setPlace({ ...place, lesson: item.id })}>
              <span className="manualTick" aria-label={done.has(item.id) ? "Done" : undefined}>{done.has(item.id) ? "✓" : ""}</span>{item.title}
            </button></li>)}</ol>
        </section>)
        : <ReferenceIndex kit={kit} query={query} onQuery={setQuery} selected={place.reference} onSelect={key => setPlace({ ...place, reference: key })} />}
      <p className="manualVersion">Written for {kit.product} firmware {content.firmware}.</p>
    </aside>

    <section className="manualStage">
      {boardConnected && place.mode === "lessons" && <div className="manualFollow">
        <label><input type="checkbox" checked={onBoard} onChange={event => setOnBoard(event.target.checked)} /> Follow along on my HexBoard</label>
        {following && <span className="manualBoardPlace" role="status">{boardError ?? (boardWhere ? `Your HexBoard: ${kit.describeWhere(boardWhere)}` : "Asking your HexBoard where it is…")}</span>}
      </div>}
      {following && <p className="manualNote">Do each step on your HexBoard. The picture below moves on as you finish each step and shows where it leads, with example sounds and settings in place of yours. Show me plays the step on the picture.</p>}
      {simError ? <p className="manualError" role="alert">{simError}</p>
        : <Board sim={sim} onWhere={setSimWhere} dimmed={following} />}
    </section>

    <article className="manualText">
      {place.mode === "lessons" && lesson && found
        ? <LessonPanel kit={kit} chapter={found.chapter.title} lesson={lesson} progress={progress} following={following}
            onShow={showMe} onRestart={() => { setProgress(startProgress()); void restart(lesson.start); }}
            onNext={nextLesson ? () => setPlace({ ...place, lesson: nextLesson.id }) : undefined} />
        : <ReferenceEntry kit={kit} entryKey={place.reference} onShow={path => void restart("", path)} />}
    </article>
  </div>;
}

// The gestures that bring a fresh simulator to where a lesson's step begins.
function scriptBefore(lesson: ManualLesson, step: number): string {
  return [lesson.start, ...lesson.steps.slice(0, step).map(s => s.show)].filter(Boolean).join("; ");
}

function LessonPanel({ kit, chapter, lesson, progress, following, onShow, onRestart, onNext }:
  { kit: ManualKit; chapter: string; lesson: ManualLesson; progress: LessonProgress; following: boolean; onShow: () => void; onRestart: () => void; onNext?: () => void }) {
  const complete = finished(progress, lesson);
  return <>
    <p className="eyebrow">{chapter}</p>
    <h2>{lesson.title}</h2>
    {following && lesson.begin && <p className="manualBegin"><strong>Before you start:</strong> {lesson.begin}</p>}
    <CourseMarkdown source={lesson.text} figures={kit.figures} />
    {lesson.more && <TopicButton id={lesson.more} topics={kit.content.topics} figures={kit.figures} />}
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

function entryFor(kit: ManualKit, key: string): ManualReference | undefined { return kit.content.reference.find(entry => entry.keys.includes(key)); }

function ReferenceIndex({ kit, query, onQuery, selected, onSelect }: { kit: ManualKit; query: string; onQuery: (q: string) => void; selected: string; onSelect: (key: string) => void }) {
  const groups = useMemo(() => {
    const words = query.trim().toLowerCase();
    const pages = kit.content.outline.filter(page => {
      if (!words) return true;
      const entry = entryFor(kit, page.key);
      const text = [kit.referenceTitle(page.key), entry?.text ?? "", ...Object.entries(entry?.rows ?? {}).flat()].join(" ").toLowerCase();
      return text.includes(words);
    });
    const titles = [...new Set(kit.content.outline.map(page => kit.referenceGroup(page.key)))];
    return titles.map(title => ({ title, pages: pages.filter(page => kit.referenceGroup(page.key) === title) })).filter(group => group.pages.length);
  }, [query, kit]);
  return <>
    <input type="search" className="manualSearch" placeholder="Search the reference" value={query} onChange={event => onQuery(event.target.value)} aria-label="Search the reference" />
    {groups.map(group => <section key={group.title} className="manualChapter">
      <h3>{group.title}</h3>
      <ol>{group.pages.map(page => <li key={page.key}>
        <button type="button" aria-current={page.key === selected ? "page" : undefined} onClick={() => onSelect(page.key)}>{kit.referenceTitle(page.key)}</button>
      </li>)}</ol>
    </section>)}
    {!groups.length && <p className="manualNote">Nothing matches “{query}”.</p>}
  </>;
}

function ReferenceEntry({ kit, entryKey, onShow }: { kit: ManualKit; entryKey: string; onShow: (path: string) => void }) {
  const page = kit.content.outline.find(candidate => candidate.key === entryKey);
  const entry = entryFor(kit, entryKey);
  if (!page || !entry) return <p>Choose a page from the list.</p>;
  // A label a page shows twice is described once, and a row of dashes only divides.
  const rows = page.rows.filter((row, at) => /[^-]/.test(row.label) && page.rows.findIndex(other => other.label === row.label) === at);
  return <>
    <p className="eyebrow">{kit.referenceGroup(entryKey)}</p>
    <h2>{kit.referenceTitle(entryKey)}</h2>
    <CourseMarkdown source={entry.text} />
    {entry.more && <TopicButton id={entry.more} topics={kit.content.topics} figures={kit.figures} />}
    {page.path && <p className="manualPath"><strong>How to get there:</strong> {kit.describePath(page.path)}</p>}
    <div className="manualActions"><button type="button" className="primary" onClick={() => onShow(page.path || kit.showPause)}>Show me</button></div>
    {rows.length > 0 && <dl className="manualRows">
      {rows.map(row => <div key={row.label}><dt>{row.label}{row.opens ? " ›" : ""}</dt><dd>{entry.rows[row.label]}</dd></div>)}
    </dl>}
    {page.moves && <dl className="manualRows">
      {page.moves.map(move => <div key={move.gesture}><dt>{kit.describePath(move.gesture)}</dt><dd>{kit.referenceTitle(move.opens)}</dd></div>)}
    </dl>}
  </>;
}

// Further reading a lesson or reference page offers: a button that opens the topic over the page.
export function TopicButton({ id, topics, figures }: { id: string; topics: ManualTopic[]; figures?: Record<string, string> }) {
  const [open, setOpen] = useState(false);
  const topic = topics.find(candidate => candidate.id === id);
  if (!topic) return null;
  return <>
    <button type="button" className="manualMore" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <span className="manualMoreIcon" aria-hidden="true">i</span>{topic.title}
    </button>
    {open && <TopicDialog title={topic.title} text={topic.text} figures={figures} onClose={() => setOpen(false)} />}
  </>;
}

function TopicDialog({ title, text, figures, onClose }: { title: string; text: string; figures?: Record<string, string>; onClose: () => void }) {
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
    <CourseMarkdown source={text} figures={figures} />
  </dialog>;
}
