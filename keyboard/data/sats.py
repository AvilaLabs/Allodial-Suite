#!/usr/bin/env python3
"""Puts our sign for sats into the Inter font, at the place of the circled S (U+24C8).

    python3 keyboard/data/sats.py FONT.ttf ...

Inter has no sign there, so another app or another font shows a plain circled S. Ours is a slanted S in a ring that stands above the digits, and it gets
heavier with the letters around it. Run it on the font as it comes from Inter. It needs fontTools.
"""
import math
import sys
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.TupleVariation import TupleVariation

NAME, CODE = 'uni24C8', 0x24C8
# The parts of one em: how tall it is, where its foot is, and the room at both sides.
TALL, FOOT, LEFT, RIGHT = .54, .39, .05, .03
# The strokes at the weights 100, 400 and 900, on a field that is 24 wide: the ring and the S.
WEIGHTS = {-1: (1.2, 1.4), 0: (2.1, 2.4), 1: (2.9, 3.4)}
S = [((3.5, -3.9), (2.9, -5.3), (1.6, -6), (0, -6)), ((0, -6), (-2.1, -6), (-3.7, -4.9), (-3.7, -3.1)), ((-3.7, -3.1), (-3.7, -1.2), (-2, -.6), (0, 0)),
     ((0, 0), (2, .6), (3.8, 1.2), (3.8, 3.1)), ((3.8, 3.1), (3.8, 4.9), (2.1, 6), (0, 6)), ((0, 6), (-1.8, 6), (-3.2, 5.2), (-3.8, 3.7))]


def line():
    """The middle of the S, with the direction at each place."""
    out = []
    for n, (a, b, c, d) in enumerate(S):
        for i in range(0 if n == 0 else 1, 11):
            t, u = i / 10, 1 - i / 10
            x, y = (u**3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t**3 * d[k] for k in (0, 1))
            dx, dy = (3 * u * u * (b[k] - a[k]) + 6 * u * t * (c[k] - b[k]) + 3 * t * t * (d[k] - c[k]) for k in (0, 1))
            lean = -math.tan(math.radians(13))
            x, dx = x + lean * y, dx + lean * dy
            long = math.hypot(dx, dy)
            out.append((x * 1.06, y * 1.06, dx / long, dy / long))
    return out


def outline(ring, s):
    """Three closed lines on the field of 24, with y going up: the outside of the ring, its inside, and the S."""
    def circle(r, way):
        far = r / math.cos(math.pi / 16)
        return [(12 + far * math.cos(way * math.pi * i / 8), 12 + far * math.sin(way * math.pi * i / 8)) for i in range(16)]
    mid, h = line(), s / 2
    one = [(x + dy * h, y - dx * h) for x, y, dx, dy in mid]
    two = [(x - dy * h, y + dx * h) for x, y, dx, dy in reversed(mid)]

    def cap(x, y, dx, dy):
        start = math.atan2(-dx, dy)
        return [(x + h * math.cos(start + math.pi * i / 8), y + h * math.sin(start + math.pi * i / 8)) for i in range(1, 8)]
    x, y, dx, dy = mid[0]
    stroke = one + cap(*mid[-1]) + two + cap(x, y, -dx, -dy)
    return circle(12, -1), circle(12 - ring, 1), [(12 + x, 12 - y) for x, y in stroke]


def put(path):
    font = TTFont(path)
    # Everything is read before there is one more sign, since the tables count them.
    font.ensureDecompiled()
    assert CODE not in font.getBestCmap(), f'{path} has a sign there already'
    em = font['head'].unitsPerEm
    place = lambda p: (round((LEFT + p[0] / 24 * TALL) * em), round((FOOT + p[1] / 24 * TALL) * em))
    shape = {w: [[place(p) for p in part] for part in outline(*strokes)] for w, strokes in WEIGHTS.items()}
    area = lambda c: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(c, c[1:] + c[:1]))
    if area(shape[0][2]) > 0:
        # The outsides go with the clock and the hole against it.
        shape = {w: [a, b, c[::-1]] for w, (a, b, c) in shape.items()}
    assert [area(c) < 0 for c in shape[0]] == [True, False, True]
    pen = TTGlyphPen(None)
    for c in shape[0][:2]:
        pen.qCurveTo(*c, None)
        pen.closePath()
    pen.moveTo(shape[0][2][0])
    for p in shape[0][2][1:]:
        pen.lineTo(p)
    pen.closePath()
    glyph = pen.glyph(dropImpliedOnCurves=False)
    font.setGlyphOrder(font.getGlyphOrder() + [NAME])
    font['glyf'][NAME] = glyph
    points = list(glyph.getCoordinates(font['glyf'])[0])
    flat = lambda w: [p for c in shape[w] for p in c]
    # The pen may begin a line at another point, so each point is looked up by where it is.
    order = [flat(0).index(p) for p in points]
    assert len(set(order)) == len(points) == len(flat(0))
    font['hmtx'][NAME] = (round((LEFT + TALL + RIGHT) * em), min(x for x, _ in points))
    moved = lambda w: [(flat(w)[i][0] - flat(0)[i][0], flat(w)[i][1] - flat(0)[i][1]) for i in order] + [(0, 0)] * 4
    font['gvar'].variations[NAME] = [TupleVariation({'wght': (-1, -1, 0)}, moved(-1)), TupleVariation({'wght': (0, 1, 1)}, moved(1))]
    for which in ('AdvWidthMap', 'LsbMap', 'RsbMap'):
        have = getattr(font['HVAR'].table, which, None)
        if have:
            have.mapping[NAME] = 0xffffffff
    for t in font['cmap'].tables:
        t.cmap[CODE] = NAME
    font.save(path)
    print(path, len(points), 'points')


for p in sys.argv[1:]:
    put(p)
