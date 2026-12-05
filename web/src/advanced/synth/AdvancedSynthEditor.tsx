import { SynthProgress } from "./SynthProgress.tsx";
import type { SynthProgress as Progress } from "./progress.ts";
import { switchEstimate } from "./loadTiming.ts";
import { editorDraft, wavetableDraft } from "./editorDraft.ts";
import { lazy, Suspense, useEffect, useState } from 'react';
import type { MidiTransport } from '../../midi/types.ts';
import { PhysicalSynthClient } from './client.ts';
import './ClassicSynthEditor.css';
import './SynthIdentity.css';
import { engineNames } from './SynthShell.tsx';
const SamplerEditor = lazy(() => import('./SamplerEditor.tsx').then(module => ({default: module.SamplerEditor})));
const PhysicalSynthEditor = lazy(() => import('./PhysicalSynthEditor.tsx').then(module => ({default: module.PhysicalSynthEditor})));
const ClassicSynthEditor = lazy(() => import('./ClassicSynthEditor.tsx').then(module => ({default: module.ClassicSynthEditor})));
const WavetableSynthEditor = lazy(() => import('./WavetableSynthEditor.tsx').then(module => ({default: module.WavetableSynthEditor})));
export function AdvancedSynthEditor({ transport, engines = false, sampler = false }: {
    transport?: MidiTransport;
    engines?: boolean;
    sampler?: boolean;
}) {
    // `engine` is the editor on screen; `board` is the engine the board is on. Choosing a tab only
    // changes the view, so looking at another engine never interrupts the sound that is playing.
    const [engine, setEngine] = useState<2 | 4 | 5 | 6 | 7>(2), [board, setBoard] = useState<2 | 4 | 5 | 6 | 7>(), [changing, setChanging] = useState(false), [error, setError] = useState(''), [progress, setProgress] = useState<Progress>();
    const [probed, setProbed] = useState<{transport: MidiTransport; success: boolean}>();
    const checking = !!transport && engines && probed?.transport !== transport;
    const away = transport && engines && probed?.success && board !== undefined && board !== engine ? engineNames[board] : undefined;
    const editorTransport = changing || away || (engines && !probed?.success) ? undefined : transport;
    const loaded = (next: 2 | 4 | 5 | 7) => { setEngine(next); setBoard(next); };
    useEffect(() => {
        if (!transport || !engines) { setProbed(undefined); setBoard(undefined); return; }
        let disposed = false;
        const client = new PhysicalSynthClient(transport);
        void client.status().then(state => {
            if (disposed) return;
            const current = state.instrument === 7 ? 7 : state.instrument === 6 && sampler ? 6 : state.instrument === 4 ? 4 : state.instrument === 5 ? 5 : 2;
            setEngine(current); setBoard(current);
            setProbed({transport, success: true});
        }).catch(error => {
            if (disposed) return;
            setError(String(error));
            setProbed({transport, success: false});
        }).finally(() => client.close());
        return () => { disposed = true; client.close(); };
    }, [transport, engines, sampler]);
    // Moves the board to the engine on screen: stop, load this engine's draft, and start again if it was playing.
    const switchBoard = async () => {
        const next = engine;
        setChanging(true);
        setError('');
        const targetPreset = next===6||next===7?undefined:editorDraft(next), startedAt = Date.now(), expectedMs = switchEstimate(board ?? next, next, targetPreset?.voiceBudget?.voices ?? 8);
        const report = (p?: Progress) => { if (p)
            setProgress({ label: p.label, startedAt, expectedMs }); };
        const c = transport ? new PhysicalSynthClient(transport, report, true) : undefined;
        try {
            if (c) {
                const state = await c.status();
                const resume = state.state !== 'stopped';
                if (next === 6 && state.instrument === 6 && resume) {
                    setBoard(next);
                    return;
                }
                setProgress({ label: 'Stopping current engine…', startedAt, expectedMs });
                await c.stop();
                for (let i = 0; i < 100; i++) {
                    if ((await c.status()).state === 'stopped')
                        break;
                    await new Promise(r => setTimeout(r, 30));
                    if (i === 99)
                        throw Error('Synth did not stop.');
                }
                const preset = targetPreset;
                if (next === 7)
                    await c.applyWavetable(wavetableDraft());
                else if (preset && preset.format === 'hexboard.advanced.v2')
                    await c.loadClassic(preset);
                else if(preset)
                    await c.load(preset);
                if (resume && next!==6)
                    await c.start(next);
            }
            setBoard(next);
        }
        catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        finally {
            c?.close();
            setProgress(undefined);
            setChanging(false);
        }
    };
    const tabs = [[2, 'strings'], [7, 'wavetable'], [4, 'juno'], [5, 'dx7'], [6, 'sampler']] as const;
    return <><nav className="engine-selector" aria-label="Synth engine">{tabs.map(([id, identity]) => <button key={id} data-engine={identity} data-board={(!!transport && board === id) || undefined}
        title={transport && board === id ? `${engineNames[id]} is on the board` : undefined} aria-pressed={engine === id}
        disabled={checking || changing || (id !== 2 && !engines && !!transport) || (id===6 && !!transport && !sampler)} onClick={() => { setError(''); setEngine(id); }}>{engineNames[id]}</button>)}</nav>
      {away && <div className="engine-away" role="status"><span>The board is on <strong>{away}</strong>. Edits to {engineNames[engine]} stay in this browser until you switch.</span>
        <button className="synth-start" disabled={changing} onClick={() => void switchBoard()}>Switch board to {engineNames[engine]}</button></div>}
      {progress && <SynthProgress progress={progress}/>} {error && <p role="alert">{error}</p>}
      <Suspense fallback={<p role="status">Opening instrument…</p>}>{checking ? <p role="status">Checking the playing instrument…</p>
        : engine===7?<WavetableSynthEditor onDeviceEngineLoaded={loaded} key={`wavetable:${transport?.label}`} transport={editorTransport} away={away}/>
        : engine===6?<SamplerEditor transport={editorTransport}/>
        : engine === 2 ? <PhysicalSynthEditor onDeviceEngineLoaded={loaded} advanced={engines} key={`physical:${transport?.label}`} transport={editorTransport} away={away}/>
        : <ClassicSynthEditor onDeviceEngineLoaded={loaded} key={`${engine}:${transport?.label}`} engine={engine} transport={editorTransport} away={away}/>}</Suspense></>;
}
