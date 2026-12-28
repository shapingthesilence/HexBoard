import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {PerformanceRow} from './PerformanceRow.tsx';
import {ModulationToolbar, ExpressionPanel, SoundSyncButtons, SynthHeader} from './SynthShell.tsx';
import {KnobRoutes, SourceMenu} from './modulationGestures.tsx';

describe('engine header', () => {
  const header = (props: Partial<Parameters<typeof SynthHeader>[0]>) => renderToStaticMarkup(<SynthHeader name="LunaWave" state="stopped" onStart={() => {}} onStop={() => {}} {...props}/>);
  it('is one row: the name, one status line and the transport', () => {
    const html = header({detail: 'Stereo · Basic Shapes table', message: 'LunaWave selected. Start the synth to play.'});
    expect(html.match(/<h2/g)).toHaveLength(1);expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).toContain('title="Stereo · Basic Shapes table"');expect(html).toContain('LunaWave selected. Start the synth to play.');
    expect(html).toContain('Start synth');expect(html).not.toContain('Stop synth');
    expect(header({state:'playing'})).toContain('Stop synth');
    // The description is a hover hint, not a second line of text.
    expect(html).not.toContain('>Stereo · Basic Shapes table<');
  });
  it('offers no start for a sound past the DSP budget, and still stops one', () => {
    const start = (props: object) => header(props).match(/<button[^>]*>(?=St(?:art|op) synth)/)![0];
    expect(start({})).toContain('data-waiting');expect(start({})).not.toContain('disabled');
    expect(start({silent: true})).toContain('disabled');expect(start({silent: true})).not.toContain('data-waiting');
    expect(start({silent: true, state: 'playing'})).not.toContain('disabled');
  });
  it('words the state itself when the editor has nothing to say, and shows progress in place of the status', () => {
    expect(header({state: 'offline'})).toContain('Connect Advanced to play · edits stay in this browser');
    expect(header({state: 'playing'})).toContain('LunaWave running');
    expect(header({state: 'elsewhere', away: 'EmberTape'})).toContain('The board is on EmberTape');
    const busy = header({activity: {label: 'Loading sound…'}});
    expect(busy).toContain('Loading sound…');expect(busy.match(/role="status"/g)).toHaveLength(1);expect(busy).not.toContain('synth-state-dot');
    expect(header({failed: true, message: 'No reply from the board.'})).toContain('class="error"');
  });
  it('names the two whole-sound buttons Load sound', () => {
    const html = renderToStaticMarkup(<SoundSyncButtons onSend={() => {}} onLoad={() => {}}/>);
    expect(html).toContain('>Load sound<');expect(html).not.toContain('Copy sound');expect(html).toContain('Editor → HexBoard');expect(html).toContain('HexBoard → Editor');
  });
});

describe('modulations under a knob', () => {
  const route = (i: number, depth: number) => ({i, short: `S${i}`, label: `Source ${i}`, color: '#fff', depth});
  const render = (routes: ReturnType<typeof route>[], extra: Partial<Parameters<typeof KnobRoutes>[0]> = {}) => renderToStaticMarkup(<KnobRoutes routes={routes} target="Brightness" onDepth={() => {}} onMenu={() => {}} {...extra}/>);
  it('shows a lone modulation as its chip, with nothing to pick', () => {
    const html = render([route(1, 16384)]);
    expect(html.match(/class="route-chip"/g)).toHaveLength(1);expect(html).not.toContain('route-pick');expect(html).toContain('S1 +25%');
  });
  it('shows one chip and a dot per source when there are several, so none is out of reach', () => {
    const html = render([route(1, 16384), route(5, -32768), route(6, 6554), route(0, 65536)]);
    expect(html.match(/class="route-chip"/g)).toHaveLength(1);expect(html.match(/class="route-pick"/g)).toHaveLength(4);
    expect(html).toContain('aria-label="Modulations on Brightness"');expect(html).toContain('aria-label="Source 6 +10%"');
    // The first is shown until one is picked; the editor's active source or an explicit pick takes over.
    expect(html).toContain('S1 +25%');expect(render([route(1, 16384), route(5, -32768)], {prefer: 5})).toContain('S5 -50%');
    expect(render([route(1, 16384), route(5, -32768), route(6, 6554)], {prefer: 5, selected: 6})).toContain('S6 +10%');
    expect(render([route(1, 16384), route(5, -32768)], {selected: 9})).toContain('S1 +25%');
  });
  it('words depths in the knob\'s own unit when given one', () => {
    expect(render([route(1, 16384), route(5, -32768)], {format: d => `${d / 65536 * 100}¢`})).toContain('aria-label="Source 5 -50¢"');
  });
  it('renders nothing but the empty row when there are no modulations', () => {
    expect(render([])).toBe('<div class="knob-routes"></div>');
  });
});

describe('loading the sound from the HexBoard', () => {
  it('warns that it replaces unsaved work, and only then', () => {
    const saved = renderToStaticMarkup(<SoundSyncButtons onSend={() => {}} onLoad={() => {}}/>);
    expect(saved).not.toContain('⚠');expect(saved).not.toContain('aria-expanded');expect(saved).not.toContain('is not saved');
    const unsaved = renderToStaticMarkup(<SoundSyncButtons unsaved onSend={() => {}} onLoad={() => {}}/>);
    expect(unsaved).toContain('⚠');expect(unsaved).toContain('aria-expanded="false"');expect(unsaved).toContain('it asks before replacing it');
    // The question itself opens on the click.
    expect(unsaved).not.toContain('role="alertdialog"');
  });
});

describe('expression panel', () => {
  it('shows its meters under a title with a button that folds them away', () => {
    const html = renderToStaticMarkup(<ExpressionPanel className="wt-expression"><meter aria-label="Velocity meter"/></ExpressionPanel>);
    expect(html).toContain('Expression');expect(html).toContain('aria-expanded="true"');expect(html).toContain('Hide the expression meters');expect(html).toContain('Velocity meter');
  });
});

describe('knob source menu', () => {
  beforeAll(() => { vi.stubGlobal('window', {innerWidth: 1200, innerHeight: 800}); });
  afterAll(() => { vi.unstubAllGlobals(); });
  const menu = (depths: number[], onClearAll?: () => void) => renderToStaticMarkup(<SourceMenu title="Brightness" x={0} y={0} onPick={() => {}} onClose={() => {}} onClearAll={onClearAll}
    choices={depths.map((depth, id) => ({id, label: `Source ${id}`, color: '#888', depth}))}/>);
  it('offers to remove every modulation when the control has any', () => {
    const html = menu([1000, 0, -2000], () => {});
    expect(html).toContain('Remove all modulation');expect(html).toContain('source-menu-clear');
  });
  it('leaves the action out when nothing modulates the control', () => {
    expect(menu([0, 0], () => {})).not.toContain('Remove all modulation');
    expect(menu([1000])).not.toContain('Remove all modulation');
  });
});

describe('folded synth controls', () => {
  it('keeps the names, tempo, history and budget available with both sections folded', () => {
    vi.stubGlobal('localStorage', {getItem: (key: string) =>
      ['hexboard.advanced.performance.hidden', 'hexboard.advanced.modulation.hidden'].includes(key) ? '1' : null});
    try {
      const html = renderToStaticMarkup(<>
        <PerformanceRow/>
        <ModulationToolbar onFold={() => {}} history="Undo" sources="Sources" hint="Drag a source" budget="DSP budget"/>
      </>);
      expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
      for (const label of ['Performance', 'Modulation', 'BPM', 'Undo', 'DSP budget']) expect(html).toContain(label);
      for (const label of ['Enable arpeggiator', 'Sources', 'Drag a source']) expect(html).not.toContain(label);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
