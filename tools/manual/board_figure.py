#!/usr/bin/env python3
"""Draws the manual's pictures of the board (manual/figures/board.svg and
commands.svg): the screen at the top left, the knob below it, the seven
command buttons below that and the 133 keys. Sync's simulated board
(web/src/manual/classic/boardShape.ts) shows the same arrangement, with the
screen and knob enlarged."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WIDTH, HEIGHT = 700, 620
SCREEN = (22, 22, 116, 116)          # x, y, width, height
KNOB = (80, 196, 30)                 # centre x, centre y, radius
COMMAND_X, COMMAND_Y, COMMAND_STEP = 80, 274, 46
KEY_X, KEY_Y, KEY_DX, KEY_DY = 190, 34, 25, 42
HEX = '0,-26 23,-13 23,13 0,26 -23,13 -23,-13'
INK, SOFT = '#e8edf2', '#9aa7b4'
LABELS = 400                         # Width of the column of names beside the board.


def keys():
    """Centres of the 133 note keys: rows of nine and ten, alternately."""
    for row in range(14):
        for column in range(10):
            if column == 0 and row % 2 == 0:
                continue  # That place in the matrix is a command button.
            yield KEY_X + (2 * column + (row & 1)) * KEY_DX, KEY_Y + row * KEY_DY


def label(x, y, text, anchor='start', size=15):
    return f'<text x="{x}" y="{y}" font-family="Helvetica, Arial, sans-serif" font-size="{size}" fill="{INK}" text-anchor="{anchor}">{text}</text>'


def board(parts, callouts=True, dim_keys=False):
    x, y, w, h = SCREEN
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH + (LABELS if callouts else 0)} {HEIGHT}" role="img">',
           f'<rect x="4" y="4" width="{WIDTH - 8}" height="{HEIGHT - 8}" rx="26" fill="#1d2126" stroke="#3a424b" stroke-width="2"/>',
           f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="6" fill="#000" stroke="#55606b" stroke-width="2"/>',
           f'<circle cx="{KNOB[0]}" cy="{KNOB[1]}" r="{KNOB[2]}" fill="#4a535e" stroke="#7a8794" stroke-width="2"/>',
           f'<circle cx="{KNOB[0]}" cy="{KNOB[1] - 18}" r="4" fill="#cfd8e1"/>']
    for kx, ky in keys():
        out.append(f'<polygon transform="translate({kx} {ky})" points="{HEX}" fill="{"#262b31" if dim_keys else "#2f6f8f"}" stroke="#15181c" stroke-width="2"/>')
    out += parts
    return '\n'.join(out + ['</svg>']) + '\n'


def command(i, fill):
    return f'<polygon transform="translate({COMMAND_X} {COMMAND_Y + i * COMMAND_STEP})" points="{HEX}" fill="{fill}" stroke="#15181c" stroke-width="2"/>'


def main():
    figures = ROOT / 'manual/figures'
    figures.mkdir(parents=True, exist_ok=True)
    text_x = WIDTH + 24
    back = f'<rect x="{WIDTH + 6}" y="4" width="{LABELS - 12}" height="{HEIGHT - 8}" rx="14" fill="#1d2126"/>'
    parts = [back] + [command(i, '#8a5fb8') for i in range(7)]
    for name, note, y, target in [('Screen', 'shows the menu', 80, (SCREEN[0] + SCREEN[2], 80)),
                                  ('Knob', 'turn to move, press to choose', 196, (KNOB[0] + KNOB[2], 196)),
                                  ('Command buttons', 'velocity and the wheels', 412, (COMMAND_X + 23, 412)),
                                  ('Keys', '133, each with its own light', 540, (KEY_X + 19 * KEY_DX + 23, 540))]:
        parts += [f'<path d="M{target[0] + 4} {target[1]} H{text_x - 10}" stroke="{SOFT}" stroke-width="1.5" stroke-dasharray="3 4" fill="none"/>',
                  label(text_x, y - 4, name, size=30), label(text_x, y + 26, note, size=21).replace(INK, SOFT)]
    (figures / 'board.svg').write_text(board(parts))
    # The command buttons alone, by group.
    colours = ['#d9a441'] * 3 + ['#5bb98c'] + ['#5a8fd6'] * 3
    parts = [back] + [command(i, colours[i]) for i in range(7)]
    for name, note, first, last in [('Velocity', 'top up, middle centre, bottom down', 0, 2),
                                    ('Toggle', 'modulation or pitch bend', 3, 3),
                                    ('Wheel', 'modulation or pitch bend', 4, 6)]:
        y = COMMAND_Y + (first + last) * COMMAND_STEP // 2
        parts += [f'<path d="M{COMMAND_X + 27} {y} H{text_x - 10}" stroke="{SOFT}" stroke-width="1.5" stroke-dasharray="3 4" fill="none"/>',
                  label(text_x, y - 4, name, size=30), label(text_x, y + 26, note, size=21).replace(INK, SOFT)]
        if last > first:
            x = COMMAND_X + 27
            top, bottom = COMMAND_Y + first * COMMAND_STEP - 22, COMMAND_Y + last * COMMAND_STEP + 22
            parts.append(f'<path d="M{x - 2} {top} H{x + 4} V{bottom} H{x - 2}" stroke="{SOFT}" stroke-width="1.5" fill="none"/>')
    (figures / 'commands.svg').write_text(board(parts, dim_keys=True))
    print(f'wrote {figures / "board.svg"} and {figures / "commands.svg"}')


if __name__ == '__main__':
    main()
