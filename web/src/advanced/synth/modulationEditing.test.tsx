import {describe, expect, it, vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {RouteMenu} from './modulationGestures.tsx';
import {filterAmountWord} from './WavetableVisuals.tsx';
import {filterGain} from './wavetableSchema.ts';

describe('modulation editing', () => {
  it('heads a modulation popover with remove, bypass and source, and puts invert beside the depth', () => {
    vi.stubGlobal('window', {innerWidth: 1000, innerHeight: 800});
    const html = renderToStaticMarkup(<RouteMenu title="LFO 1 → Offset" color="#fff" depth={1000} x={0} y={0} bypassed={false} onBypass={() => {}} onDepth={() => {}} onClose={() => {}}/>);
    const title = html.slice(html.indexOf('route-menu-title'), html.indexOf('route-menu-depth'));
    expect(title.indexOf('Remove LFO 1')).toBeLessThan(title.indexOf('role="switch"'));
    expect(title.indexOf('role="switch"')).toBeLessThan(title.indexOf('LFO 1 → Offset</span>'));
    expect(html.slice(html.indexOf('route-menu-depth'))).toContain('aria-label="Invert"');
    expect(html).not.toContain('route-menu-actions');
    vi.unstubAllGlobals();
  });
  it('drags a bell or shelf amount in dB, flat near zero', () => {
    expect(filterGain(filterAmountWord(12.0412))).toBeCloseTo(4, 2);
    expect(filterGain(filterAmountWord(-6))).toBeCloseTo(10 ** (-6 / 20), 2);
    expect(filterAmountWord(.3)).toBe(32768);
    expect(filterAmountWord(40)).toBe(65535);
  });
});
