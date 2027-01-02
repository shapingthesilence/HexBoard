#!/usr/bin/env python3
"""Check and export the HexBoard manual that Sync shows in its Manual tab.

The manual's lessons and reference live in manual/*.md. This tool builds the
simulator (the firmware itself against a simulated board; see simulator.cpp)
natively, then:

  * crawls every page and list reachable from the main menu by turning and
    pressing the knob, giving the outline: each page, its rows and the turns
    and presses that reach it;
  * checks the reference describes every page and every fixed row of the
    outline, and names nothing that is not there;
  * plays every lesson's demonstrations in a fresh simulator and checks each
    step ends where the lesson says it does;
  * compares Sync's exported copy (web/src/manual/classic/generated): the same
    text, and the same screen, lights and menu position on every page and
    lesson step.

--export also builds the simulator as WebAssembly (Emscripten) and writes
simulator.mjs, manual.json and the lessons' figures to Sync's folder. Only
what the manual shows is exported.

A lesson shows a figure from manual/figures with a paragraph of its own:
![What it shows](name.svg)

A topic (manual/topics/ID.md: "# Title", then text) is further reading that
Sync opens over the page. A lesson or reference entry offers it with a line of
its own: more: ID. Every topic must be offered somewhere.
"""
import argparse
import json
import os
import re
import select
import shutil
import struct
import subprocess
import sys
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_simulator import BUILD, ROOT, build_native, build_wasm  # noqa: E402

MANUAL = ROOT / 'manual'
GENERATED = ROOT / 'web/src/manual/classic/generated'
FLAG_NAMES = {'editing': 1, 'list': 2, 'back': 4, 'asleep': 8, 'busy': 16}
# Rows the crawl must not press: they end the session or only repeat another row's page.
UNPRESSED = {('Advanced', 'Update Firmware'), ('Advanced', 'Reset Defaults')}
LEDS, SCREEN = 140 * 6, 128 * 128  # A picture is the menu report, then these.


class Sim:
    """One simulator process, freshly started on the main menu."""
    def __init__(self, binary):
        self.p = subprocess.Popen([str(binary)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, bufsize=0)
        self.said = []

    def ask(self, line):
        self.said.append(line)
        self.p.stdin.write(line.encode() + b'\n')
        self.p.stdin.flush()
        # A firmware loop that never ends would otherwise stall the whole check.
        if not select.select([self.p.stdout], [], [], 30)[0]:
            self.p.kill()
            sys.exit('simulator: no answer within 30 seconds after: ' + ' / '.join(self.said))
        return self.p.stdout.readline().rstrip(b'\n').decode('latin-1')

    def play(self, script):
        if not script:
            return True
        ok = self.ask('play ' + script) == 'ok'
        self.ask('run')
        return ok

    def where(self):
        flags, row, rows, title, label, value = self.ask('where').split('|', 5)
        return {'title': title, 'label': label, 'value': value, 'flags': int(flags), 'row': int(row), 'rows': int(rows)}

    def picture(self):
        return bytes.fromhex(self.ask('picture'))

    def close(self):
        self.p.stdin.close()
        self.p.wait()


def visit(binary, script):
    sim = Sim(binary)
    try:
        ok = sim.play(script)
        return sim.where() if ok else None
    finally:
        sim.close()


def join(*parts):
    return '; '.join(p for p in parts if p)


def turn(delta):
    """The knob turns that move the highlight delta rows down (negative: up)."""
    return f'cw {delta}' if delta > 0 else f'ccw {-delta}' if delta < 0 else ''


def key_of(where):
    return ('List: ' if where['flags'] & FLAG_NAMES['list'] else '') + where['title']


# ---- The outline ----------------------------------------------------------------
# Rows that only show once a switch is on, or a mode chosen: each script ends on
# the page in that state, and its extra rows join the page's outline.
SEEDS = [
    'cw 7; click; cw 1; click; ccw 2; click',         # Synth with Synth Mode MonoArp: the arpeggiator rows.
    'cw 7; click; cw 1; click; ccw 3; click',         # Synth with Synth Mode MonoLeg: Porta.
    'click; ccw 1; click; click; cw 2; click',        # Intonation with Dynamic JI and BPM Sync on.
    'cw 10; click; cw 17; click; cw 8; click; click', # Serial Debug, enabled.
    'cw 10; click; cw 17; click; cw 10; click',       # Advanced with Color Dither on.
]


def read_rows(binary, pool, path, ancestors):
    """The rows of the page a script ends on: what each shows and what pressing it does."""
    here = visit(binary, path)
    key = key_of(here)
    listed = bool(here['flags'] & FLAG_NAMES['list'])
    reach = [join(path, turn(i - here['row'])) for i in range(here['rows'])]
    shown = list(pool.map(lambda script: visit(binary, script), reach))
    pressed = list(pool.map(
        lambda pair: None if (here['title'], pair[1]['label']) in UNPRESSED else visit(binary, join(pair[0], 'click')), zip(reach, shown)))
    rows = []
    for script, row, after in zip(reach, shown, pressed):
        if row['flags'] & FLAG_NAMES['back']:
            continue
        out = {'label': row['label'], 'value': row['value']}
        target = key_of(after) if after else key
        if after is None:
            out['kind'] = 'action'
        elif target != key and target not in ancestors:
            out['opens'] = target
            out['path'] = join(script, 'click')
            out['title'] = after['title']
        elif target != key:
            out['kind'] = 'choice' if listed else 'action'   # Chosen, and back to the menu.
        elif after['flags'] & FLAG_NAMES['editing']:
            out['kind'] = 'value'
        elif after['value'] != row['value']:
            out['kind'] = 'switch'
        else:
            out['kind'] = 'choice' if listed else 'action'
        # A list's library rows (its tunings, sounds, folders...) are not part of the outline.
        if not (listed and out.get('kind') == 'choice'):
            rows.append(out)
    return key, listed, rows


def crawl(binary):
    """Every page and list reachable from the main menu, the turns and presses
    that reach each, and its rows. A list's rows are the player's library
    except those that open a page or change a setting."""
    start = visit(binary, '')
    pages = {key_of(start): {'key': key_of(start), 'title': start['title'], 'path': '', 'kind': 'page', 'rows': []}}
    parents = {key_of(start): None}
    queue = deque([key_of(start)])

    def ancestors_of(key):
        found = set()
        while key is not None:
            found.add(key)
            key = parents[key]
        return found

    def add(key, rows):
        entry = pages[key]
        for row in rows:
            target, path, title = row.get('opens'), row.pop('path', None), row.pop('title', None)
            if target and target not in pages:
                pages[target] = {'key': target, 'title': title, 'path': path, 'kind': 'page', 'rows': []}
                parents[target] = key
                queue.append(target)
            if not any(known['label'] == row['label'] and known.get('opens') == row.get('opens') and known.get('kind') == row.get('kind')
                       for known in entry['rows']):
                entry['rows'].append(row)

    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        def drain():
            while queue:
                key = queue.popleft()
                _, listed, rows = read_rows(binary, pool, pages[key]['path'], ancestors_of(key))
                pages[key]['kind'] = 'list' if listed else 'page'
                add(key, rows)
        drain()
        for seed in SEEDS:
            key = key_of(visit(binary, seed))
            if key not in pages:
                sys.exit(f'manual: the seed {seed!r} ends on {key!r}, which the crawl did not reach')
            _, _, rows = read_rows(binary, pool, seed, ancestors_of(key))
            known = {row['label'] for row in pages[key]['rows']}
            add(key, [dict(row, conditional=True) for row in rows if row['label'] not in known])
            drain()
    return pages


# ---- Lessons and reference ----------------------------------------------------
CONDITION = re.compile(r'(~?\w[\w-]*)=("[^"]*"|\S+)')
FIELDS = ('page', 'label', 'value', 'row')


def conditions(text, where):
    out = {}
    for key, value in CONDITION.findall(text):
        value = value.strip('"')
        name = key.lstrip('~')
        if name not in FIELDS and name not in FLAG_NAMES:
            raise ValueError(f'{where}: unknown condition {name!r}')
        out[key] = value
    # ~name=value: the demo board's own library or setting, checked on the simulator only.
    if not out or all(k.startswith('~') for k in out):
        raise ValueError(f'{where}: a condition needs something a real board can check (not only ~ terms)')
    return out


def matches(cond, where):
    for key, value in cond.items():
        name = key.lstrip('~')
        if name in FLAG_NAMES:
            if bool(where['flags'] & FLAG_NAMES[name]) != (value in ('yes', 'true', 'on')):
                return False
        elif name == 'page':
            if where['title'] != value:
                return False
        elif name == 'row':
            if str(where['row']) != value:
                return False
        elif where[name] != value:
            return False
    return True


def parse_chapter(path):
    """# Title / summary: / ## Lesson {#id} / prose / start: / begin: / more: / step: + show:, until:, hint:, then:"""
    chapter = {'id': re.sub(r'^\d+-', '', path.stem), 'title': '', 'summary': '', 'lessons': []}
    lesson = step = None
    for number, line in enumerate(path.read_text().splitlines(), 1):
        where = f'{path.name}:{number}'
        if line.startswith('# '):
            chapter['title'] = line[2:].strip()
        elif line.startswith('## '):
            m = re.match(r'## (.+?)\s*\{#([\w-]+)\}\s*$', line)
            if not m:
                raise ValueError(f'{where}: a lesson needs an id: ## Title {{#id}}')
            lesson = {'id': m.group(2), 'title': m.group(1), 'start': '', 'begin': '', 'more': '', 'text': [], 'steps': []}
            chapter['lessons'].append(lesson)
            step = None
        elif lesson is None:
            if line.startswith('summary:'):
                chapter['summary'] = line[8:].strip()
            elif line.strip():
                raise ValueError(f'{where}: text before the first lesson')
        elif re.match(r'(start|begin|more):', line):
            field, _, value = line.partition(':')
            lesson[field] = value.strip()
        elif line.startswith('step:'):
            step = {'do': line[5:].strip(), 'show': '', 'until': None, 'hint': '', 'then': '', 'line': where}
            lesson['steps'].append(step)
        elif step is not None and re.match(r'(show|until|hint|then):', line):
            field, _, value = line.partition(':')
            step[field] = conditions(value, where) if field == 'until' else value.strip()
        elif step is not None and line.strip():
            raise ValueError(f'{where}: a step takes show:, until:, hint: and then: lines; leave a blank line before more text')
        else:
            step = None if not line.strip() else step
            lesson['text'].append(line)
    for lesson in chapter['lessons']:
        lesson['text'] = unwrap('\n'.join(lesson['text']))
        for step in lesson['steps']:
            if not step['until'] or not step['show']:
                raise ValueError(f"{step['line']}: every step needs until: and show:")
        if lesson['start'] and not lesson['begin']:
            raise ValueError(f"{path.name}: lesson {lesson['id']} has start: without begin: (what to tell a player on the board)")
    return chapter


def unwrap(text):
    """Joins hard-wrapped lines: paragraphs become one line, list items and headings one line each."""
    out = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped:
            out.append('')
        elif re.match(r'([-*]|\d+\.)\s|#|!\[', stripped) or not out or not out[-1] or out[-1].startswith(('#', '![')):
            out.append(stripped)
        else:
            out[-1] += ' ' + stripped
    return '\n'.join(out).strip()


FIGURES = MANUAL / 'figures'
FIGURE = re.compile(r'!\[([^\]]+)\]\(([\w.-]+\.svg)\)')


def text_figures(name, text):
    """The figures a lesson or topic shows, and its problems: a figure is a paragraph of its own, in manual/figures."""
    names, problems = [], []
    for paragraph in text.split('\n'):
        if '![' not in paragraph:
            continue
        m = FIGURE.fullmatch(paragraph.strip())
        if not m:
            problems.append(f'{name}: a figure is a paragraph of its own: ![What it shows](name.svg)')
        elif not (FIGURES / m.group(2)).is_file():
            problems.append(f'{name}: manual/figures/{m.group(2)} does not exist')
        else:
            names.append(m.group(2))
    return names, problems


def parse_topic(path):
    """# Title / text, with ## headings, lists and figures."""
    lines = path.read_text().splitlines()
    if not lines or not lines[0].startswith('# '):
        raise ValueError(f'{path.name}:1: a topic starts with its title: # Title')
    return {'id': path.stem, 'title': lines[0][2:].strip(), 'text': unwrap('\n'.join(lines[1:]))}


def parse_reference(path):
    """## Key[ | Key] / description / more: topic / - Row label: description"""
    entries, current = {}, None
    for number, line in enumerate(path.read_text().splitlines(), 1):
        if line.startswith('## '):
            keys = [k.strip() for k in line[3:].split('|')]
            current = {'keys': keys, 'text': [], 'rows': {}, 'more': ''}
            for k in keys:
                if k in entries:
                    raise ValueError(f'{path.name}:{number}: {k} is described twice')
                entries[k] = current
        elif current and line.startswith('more:'):
            current['more'] = line[5:].strip()
        elif current and line.startswith('- ') and ':' in line:
            label, _, text = line[2:].partition(':')
            current['rows'][label.strip()] = text.strip()
        elif current and current['rows'] and line.startswith('  ') and line.strip():
            last = next(reversed(current['rows']))
            current['rows'][last] += ' ' + line.strip()
        elif current:
            current['text'].append(line)
    for entry in entries.values():
        if isinstance(entry['text'], list):
            entry['text'] = unwrap('\n'.join(entry['text']))
    return entries


def check_reference(outline, reference):
    problems = []
    for key, page in outline.items():
        entry = reference.get(key)
        if not entry or not entry['text']:
            problems.append(f'reference: no description of {key!r} (reached by: {page["path"] or "start"})')
            continue
        for row in page['rows']:
            if row['label'].strip('-') and row['label'] not in entry['rows']:  # A row of dashes only divides.
                problems.append(f'reference: {key} has no description of its row {row["label"]!r}')
    for key, entry in reference.items():
        if key not in outline:
            problems.append(f'reference: {key!r} is not a page the crawl reached')
        else:
            labels = {r['label'] for r in outline[key]['rows']}
            for label in entry['rows']:
                if label not in labels:
                    problems.append(f'reference: {key} has no row {label!r}')
    return problems


def check_lesson(binary, chapter, lesson):
    problems = []
    sim = Sim(binary)
    try:
        if lesson['start'] and not sim.play(lesson['start']):
            problems.append(f"{chapter['id']}/{lesson['id']}: start: uses an unknown gesture")
        for step in lesson['steps']:
            # Coaching completes a step when the board's position changes and then matches,
            # so a step must move the menu somewhere: otherwise it would tick itself off.
            before = sim.where()
            if not sim.play(step['show']):
                problems.append(f"{step['line']}: show: uses an unknown gesture")
                break
            where = sim.where()
            if where == before:
                problems.append(f"{step['line']}: {step['show']!r} leaves the menu report unchanged, so it cannot be coached")
                break
            if not matches(step['until'], where):
                problems.append(f"{step['line']}: after {step['show']!r} the menu shows {where}, not {step['until']}")
                break
    finally:
        sim.close()
    return problems


# ---- Sync's copy ----------------------------------------------------------------
def native_pictures(binary, tour):
    sim = Sim(binary)
    try:
        pictures = []
        for script in tour:
            sim.play(script)
            pictures.append(sim.picture())
        return pictures
    finally:
        sim.close()


def difference(ours, theirs):
    """What a player would see differ between two pictures, or '' for nothing."""
    screen = len(ours) - SCREEN
    menu = screen - LEDS
    if ours[:menu] != theirs[:menu]:
        return 'the menu is in another place'
    keys = sum(any(abs(a - b) > 1024 for a, b in zip(struct.unpack_from('<3H', ours, menu + key * 6), struct.unpack_from('<3H', theirs, menu + key * 6)))
               for key in range(140))
    if keys:
        return f'{keys} keys are lit differently'
    pixels = sum(a != b for a, b in zip(ours[screen:], theirs[screen:]))
    return f'{pixels} pixels differ' if pixels else ''


def check_sync_copy(binary, manual, jobs, figures):
    """Sync's exported Manual must say and show what this firmware does. Code
    that changes neither needs no new export."""
    redo = 'Run `make manual-export`, then Sync\'s tests, and commit web/src/manual/classic/generated.'
    try:
        theirs = json.loads((GENERATED / 'manual.json').read_text())
    except FileNotFoundError:
        sys.exit(f'Sync has no exported Manual in {GENERATED}. {redo}')
    ours = json.loads(json.dumps(manual))
    changed = [part for part in ours if ours[part] != theirs.get(part)]
    if changed:
        sys.exit(f'Sync\'s Manual has other {", ".join(changed)} than this firmware. {redo}')
    exported = {path.name for path in (GENERATED / 'figures').glob('*')} if (GENERATED / 'figures').is_dir() else set()
    stale = sorted(name for name in figures | exported if name not in figures or name not in exported
                   or (GENERATED / 'figures' / name).read_bytes() != (FIGURES / name).read_bytes())
    if stale:
        sys.exit(f'Sync\'s Manual has other figures than this firmware: {", ".join(stale)}. {redo}')
    tours = [(page['key'], [page['path']]) for page in manual['outline']]
    tours += [(f"{chapter['id']}/{lesson['id']}", [lesson['start']] + [step['show'] for step in lesson['steps']]) for chapter, lesson in jobs]
    report = len(native_pictures(binary, [''])[0]) - LEDS - SCREEN
    played = subprocess.run(['node', str(ROOT / 'tools/manual/sync_pictures.mjs'), str(GENERATED / 'simulator.mjs'), str(report)],
                            input=json.dumps([scripts for _, scripts in tours]).encode(), check=True, stdout=subprocess.PIPE).stdout.splitlines()
    problems = []
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        for (name, _), pictures, line in zip(tours, pool.map(lambda tour: native_pictures(binary, tour[1]), tours), played):
            for number, (a, b) in enumerate(zip(pictures, json.loads(line))):
                found = difference(a, bytes.fromhex(b))
                if found:
                    problems.append(f'  {name}{f", step {number}" if number else ""}: {found}')
                    break
    if problems:
        sys.exit('\n'.join([f'Sync\'s Manual shows {len(problems)} pages or lessons differently:', *problems[:12], redo]))
    print(f'manual: Sync says and shows what this firmware does ({len(tours)} pages and lessons compared)')


TYPES = """// Generated by tools/manual/build_manual.py. Do not edit.
export interface SimulatorModule {
  HEAPU8: Uint8Array; HEAPU16: Uint16Array;
  _sim_begin(): void; _sim_step(ms: number): void; _sim_turn(detents: number): void; _sim_press(pressed: number): void;
  _sim_key(key: number, down: number): void; _sim_play(script: number): number; _sim_busy(): number;
  _sim_frame(): number; _sim_frame_serial(): number; _sim_now(): number; _sim_rotation(): number;
  _sim_where(): number; _sim_where_bytes(): number;
  _sim_knob_turns(): number; _sim_knob_pressed(): number; _sim_key_down(): number; _sim_leds(): number;
  _malloc(bytes: number): number; _free(pointer: number): void;
  stringToUTF8(text: string, pointer: number, bytes: number): void; lengthBytesUTF8(text: string): number;
}
export default function createSimulator(options?: object): Promise<SimulatorModule>;
"""


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--export', action='store_true', help="write simulator.mjs, manual.json and figures to Sync (web/src/manual/classic/generated)")
    p.add_argument('--outline', action='store_true', help='print the crawled outline and stop')
    p.add_argument('--no-sync', action='store_true', help="skip comparing with Sync's exported copy")
    a = p.parse_args()
    binary = build_native()
    outline = crawl(binary)
    if a.outline:
        print(json.dumps(outline, indent=1))
        return
    chapters = [parse_chapter(path) for path in sorted(MANUAL.glob('[0-9]*.md'))]
    reference = parse_reference(MANUAL / 'reference.md')
    topics = [parse_topic(path) for path in sorted((MANUAL / 'topics').glob('*.md'))]
    problems = check_reference(outline, reference)
    ids, jobs, figures = set(), [], set()
    for chapter in chapters:
        for lesson in chapter['lessons']:
            if lesson['id'] in ids:
                problems.append(f"lesson id {lesson['id']} is used twice")
            ids.add(lesson['id'])
            jobs.append((chapter, lesson))
            names, found = text_figures(f"{chapter['id']}/{lesson['id']}", lesson['text'])
            figures.update(names)
            problems += found
    # Topics: each offered by a lesson or reference entry, and every offer names one.
    offers = [(f"{chapter['id']}/{lesson['id']}", lesson['more']) for chapter, lesson in jobs if lesson['more']]
    offers += [(f"reference {entry['keys'][0]}", entry['more']) for entry in reference.values() if entry['more']]
    for where, topic in offers:
        if topic not in {t['id'] for t in topics}:
            problems.append(f'{where}: more: {topic} is not a topic in manual/topics')
    for topic in topics:
        if topic['id'] not in {t for _, t in offers}:
            problems.append(f"manual/topics/{topic['id']}.md: no lesson or reference entry offers it (more: {topic['id']})")
        names, found = text_figures(f"topics/{topic['id']}", topic['text'])
        figures.update(names)
        problems += found
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 4) as pool:
        for found in pool.map(lambda job: check_lesson(binary, *job), jobs):
            problems += found
    steps = sum(len(lesson['steps']) for _, lesson in jobs)
    print(f'manual: {len(outline)} pages, {len(jobs)} lessons, {steps} steps and {len(topics)} topic{"s" if len(topics) != 1 else ""} checked on the simulator')
    if problems:
        print('\n'.join(problems))
        sys.exit(1)
    references, seen = [], set()
    for entry in reference.values():
        if id(entry) in seen:
            continue
        seen.add(id(entry))
        references.append({'keys': entry['keys'], 'text': entry['text'], 'rows': entry['rows'], 'more': entry['more']})
    # The version the board itself shows, on its Advanced page.
    version = next((row['label'][9:] for page in outline.values() for row in page['rows'] if row['label'].startswith('Firmware ')), '')
    manual = {'format': 1, 'firmware': version, 'flags': FLAG_NAMES,
              'chapters': [{**c, 'lessons': [{**l, 'steps': [{k: v for k, v in s.items() if k != 'line'} for s in l['steps']]} for l in c['lessons']]}
                           for c in chapters],
              'reference': references, 'topics': topics, 'outline': list(outline.values())}
    if a.export:
        GENERATED.mkdir(parents=True, exist_ok=True)
        build_wasm(GENERATED / 'simulator.mjs')
        (GENERATED / 'simulator.d.mts').write_text(TYPES)
        shutil.rmtree(GENERATED / 'figures', ignore_errors=True)
        if figures:
            (GENERATED / 'figures').mkdir()
            for name in sorted(figures):
                shutil.copy(FIGURES / name, GENERATED / 'figures' / name)
        (GENERATED / 'manual.json').write_text(json.dumps(manual, indent=1) + '\n')
        print(f'exported {GENERATED / "simulator.mjs"}, {GENERATED / "manual.json"} and {len(figures)} figures')
    elif not a.no_sync:
        check_sync_copy(binary, manual, jobs, figures)


if __name__ == '__main__':
    main()
