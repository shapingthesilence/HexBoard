#!/usr/bin/env python3
"""Draws the manual's pictures of the board (manual/figures/board.svg and
commands.svg), in proportion: 133 keys in rows of nine and ten, and left of
them the screen, the knob below it, and the seven command buttons, which
continue the keys' stagger beside rows seven to thirteen. Sync's simulated
board (web/src/manual/classic/boardShape.ts) places the buttons the same way
and enlarges the screen."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DX, DY = 25, 42                      # Half a key across, one row down.
LEFT, TOP = 150, 48                  # Where coordCol 0, row 0 would be.
HEX = '0,-26 23,-13 23,13 0,26 -23,13 -23,-13'
WIDTH, HEIGHT = LEFT + 19 * DX + 56, TOP + 13 * DY + 56
LABELS = 400                         # Width of the column of names beside the board.
FIRST_COMMAND_ROW = 6
INK, SOFT = '#e8edf2', '#9aa7b4'


def at(coord_col, row):
    return LEFT + coord_col * DX, TOP + row * DY


def first(row):
    """Where a row's first key sits, in half keys: rows of ten start half a key further left."""
    return 1 if row & 1 else 2


def keys():
    for row in range(14):
        for column in range(10):
            if column == 0 and row % 2 == 0:
                continue  # That place in the scan matrix is a command button.
            yield at(2 * column + (row & 1), row)


def commands():
    """Top to bottom: a key and a half left of the first key of rows seven to thirteen."""
    return [at(first(row) - 3, row) for row in range(FIRST_COMMAND_ROW, FIRST_COMMAND_ROW + 7)]


SCREEN = (at(-1.7, 3)[0] - 39, at(0, 3)[1] - 50, 78, 92)   # The display module: x, y, width, height.
KNOB = (at(-1.9, 4.85)[0], at(0, 4.85)[1], 31)


def outline():
    """The case: straight sides with the corners cut off, the largest cut above the screen."""
    left, right, top, bottom = SCREEN[0] - 14, WIDTH - 6, 6, HEIGHT - 6
    points = [(at(1, 0)[0] - 40, top), (right - 60, top), (right, top + 60), (right, bottom - 50), (right - 50, bottom),
              (left + 90, bottom), (left, bottom - 90), (left, SCREEN[1] - 16)]
    return '<polygon points="' + ' '.join(f'{x:.0f},{y:.0f}' for x, y in points) + '" fill="#1d2126" stroke="#3a424b" stroke-width="2" stroke-linejoin="round"/>'


def hexagon(x, y, fill):
    return f'<polygon transform="translate({x:g} {y:g})" points="{HEX}" fill="{fill}" stroke="#15181c" stroke-width="2"/>'


def label(x, y, text, size, colour=INK):
    return f'<text x="{x}" y="{y}" font-family="Helvetica, Arial, sans-serif" font-size="{size}" fill="{colour}">{text}</text>'


def callout(x, y, name, note, text_y=None):
    text_x, text_y = WIDTH + 30, y if text_y is None else text_y
    bend = f' L{WIDTH + 8} {text_y}' if text_y != y else ''
    return [f'<path d="M{x:g} {y:g} H{WIDTH - 12}{bend} H{text_x - 10}" stroke="{SOFT}" stroke-width="1.5" stroke-dasharray="3 4" fill="none"/>',
            label(text_x, text_y - 4, name, 30), label(text_x, text_y + 26, note, 21, SOFT)]


def board(command_fills, key_fill, extra):
    x, y, w, h = SCREEN
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH + LABELS} {HEIGHT}" role="img">', outline(),
           f'<rect x="{WIDTH + 6}" y="6" width="{LABELS - 12}" height="{HEIGHT - 12}" rx="14" fill="#1d2126"/>',
           f'<rect x="{x:g}" y="{y:g}" width="{w}" height="{h}" rx="5" fill="#0d0f12" stroke="#55606b" stroke-width="2"/>',
           f'<rect x="{x + 8:g}" y="{y + 12:g}" width="{w - 16}" height="{w - 16}" fill="#000"/>',
           f'<circle cx="{KNOB[0]:g}" cy="{KNOB[1]:g}" r="{KNOB[2]}" fill="#30363d" stroke="#7a8794" stroke-width="2"/>',
           f'<circle cx="{KNOB[0]:g}" cy="{KNOB[1] - 19:g}" r="3.5" fill="#cfd8e1"/>']
    out += [hexagon(kx, ky, key_fill) for kx, ky in keys()]
    out += [hexagon(cx, cy, fill) for (cx, cy), fill in zip(commands(), command_fills)]
    return '\n'.join(out + extra + ['</svg>']) + '\n'


def main():
    figures = ROOT / 'manual/figures'
    figures.mkdir(parents=True, exist_ok=True)
    buttons = commands()
    extra = (callout(SCREEN[0] + SCREEN[2], SCREEN[1] + 30, 'Screen', 'shows the menu', 70)
             + callout(KNOB[0] + KNOB[2], KNOB[1], 'Knob', 'turn to move, press to choose', 210)
             + callout(buttons[3][0] + 24, buttons[3][1], 'Command buttons', 'velocity and the wheels')
             + callout(at(19, 12)[0] + 24, at(19, 12)[1] + 30, 'Keys', '133, each with its own light'))
    (figures / 'board.svg').write_text(board(['#8a5fb8'] * 7, '#2f6f8f', extra))
    # The command buttons alone, by group.
    extra = []
    for name, note, group in [('Velocity', 'top up, middle centre, bottom down', buttons[0:3]),
                              ('Toggle', 'modulation or pitch bend', buttons[3:4]),
                              ('Wheel', 'modulation or pitch bend', buttons[4:7])]:
        middle = group[len(group) // 2]
        extra += callout(max(x for x, _ in group) + 24, middle[1], name, note)
    (figures / 'commands.svg').write_text(board(['#d9a441'] * 3 + ['#5bb98c'] + ['#5a8fd6'] * 3, '#262b31', extra))
    print(f'wrote {figures / "board.svg"} and {figures / "commands.svg"}')


if __name__ == '__main__':
    main()
