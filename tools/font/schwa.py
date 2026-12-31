# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools", "brotli"]
# ///
"""Builds the two letters the game's font lacks: the Azerbaijani schwa, U+0259 and U+018F.

    uv run tools/font/schwa.py

Both come from the font's own upright "e" turned by 180 degrees, so they keep its curves and its weight axis. The
italic ones lean over by the angle of the italic font. They are not made of its "e", whose bar is not level: turned, that
one is read as an "a".
The capital is not the small one blown up, which would be too bold: its upright strokes are taken from a lighter "e"
and its level ones from another, so that both come out as thick as in the capital "O".

The result is a font of its own with a name of its own. Sofia Sans is under the SIL Open Font License, and so are these two files.
"""
import copy
import pathlib

from fontTools.fontBuilder import FontBuilder
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables.ttProgram import Program
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphCoordinates
from fontTools.ttLib.tables.TupleVariation import TupleVariation
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'node_modules/@fontsource-variable/sofia-sans-extra-condensed'
OUT = ROOT / 'src/ui/fonts'
FAMILY = 'Sunset Schwa'
# The game uses 400 to 900. The source is one straight line from 400 to its end, so two masters say it all.
LIGHT, HEAVY = 400, 1000
SMALL, CAPITAL = 'uni0259', 'uni018F'


class Source:
    """The font at any weight."""

    def __init__(self, style):
        self.font = TTFont(SOURCE / f'files/sofia-sans-extra-condensed-latin-wght-{style}.woff2')
        # Four letters are quick to redraw at any weight, the whole font is not.
        options = Options()
        options.drop_tables += ['GSUB', 'GPOS', 'GDEF']
        few = Subsetter(options)
        few.populate(text='eoOC')
        few.subset(self.font)
        self.cache = {}

    def at(self, weight):
        if weight not in self.cache:
            self.cache[weight] = instantiateVariableFont(copy.deepcopy(self.font), {'wght': weight})
        return self.cache[weight]

    def points(self, char, weight):
        f = self.at(weight)
        name = f.getBestCmap()[ord(char)]
        coords, ends, flags = f['glyf'][name].getCoordinates(f['glyf'])
        return list(coords), list(ends), list(flags), f['hmtx'][name][0]


def crossings(coords, ends, flags, at, axis):
    """Where a level (axis 1) or upright (axis 0) line at `at` cuts the outline."""
    out, start = [], 0
    for end in ends:
        pts = [(*coords[i], flags[i] & 1) for i in range(start, end + 1)]
        start = end + 1
        # Every off-curve point gets on-curve neighbours, then each piece is a line or one quadratic.
        full = []
        for i, p in enumerate(pts):
            q = pts[(i + 1) % len(pts)]
            full.append(p)
            if not p[2] and not q[2]:
                full.append(((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 1))
        first = next(i for i, p in enumerate(full) if p[2])
        full = full[first:] + full[:first] + [full[first]]
        i = 0
        while i < len(full) - 1:
            step = 1 if full[i + 1][2] else 2
            a, b, c = full[i], full[i + 1], full[i + step]
            i += step
            prev = a
            for k in range(1, 33):
                t = k / 32
                now = tuple((1 - t) ** 2 * a[j] + 2 * t * (1 - t) * b[j] + t * t * c[j] for j in (0, 1)) if step == 2 else tuple(a[j] + (c[j] - a[j]) * t for j in (0, 1))
                if (prev[axis] - at) * (now[axis] - at) < 0 or prev[axis] == at:
                    u = (at - prev[axis]) / ((now[axis] - prev[axis]) or 1)
                    out.append(prev[1 - axis] + (now[1 - axis] - prev[1 - axis]) * u)
                prev = now
    return sorted(out)


def box(coords):
    xs, ys = [p[0] for p in coords], [p[1] for p in coords]
    return min(xs), min(ys), max(xs), max(ys)


def strokes(coords, ends, flags):
    """Thickness of the upright stroke on the right and of the level one at the bottom."""
    x0, y0, x1, y1 = box(coords)
    # At some height the bar of the "e" runs into the stroke, so the thinnest place counts.
    sides = [crossings(coords, ends, flags, y0 + (y1 - y0) * k / 40 + 0.123, 1) for k in range(12, 29)]
    foot = crossings(coords, ends, flags, (x0 + x1) / 2 + 0.123, 0)
    return min(s[-1] - s[-2] for s in sides), foot[1] - foot[0]


def search(f, goal, lo, hi):
    """The weight at which the growing `f` reaches `goal`."""
    for _ in range(14):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if f(mid) < goal else (lo, mid)
    return round((lo + hi) / 2, 1)


def turned(src, weight):
    """The "e" turned around the middle of its own height and width."""
    coords, ends, flags, width = src.points('e', weight)
    _, y0, _, y1 = box(coords)
    return [(width - x, y0 + y1 - y) for x, y in coords], ends, flags, width


def small(src, plain, weight, slant):
    """The turned "e" in the frame of the "o"."""
    if not slant:
        return turned(plain, weight)
    o, o_ends, o_flags, o_width = src.points('o', weight)
    stem = strokes(upright(o, slant), o_ends, o_flags)[0]
    coords, ends, flags, _ = turned(plain, search(lambda w: strokes(*turned(plain, w)[:3])[0], stem, 1, 1000))
    e, _, _, width = src.points('e', weight)
    # The margins of the italic "e", left and right changed places. Slanted letters do not stand in the middle of
    # their width; the "o", which is the same both ways round, says how far off they are.
    o_box, e_box, own = box(upright(o, slant)), box(upright(e, slant)), box(coords)
    shift = width + (o_box[0] + o_box[2] - o_width) - e_box[2] - own[0]
    k = (e_box[2] - e_box[0]) / (own[2] - own[0])
    return [((x - own[0]) * k + own[0] + shift + y * slant, y) for x, y in coords], ends, flags, width


def capital(src, plain, weight, slant):
    """The turned "e" in the frame of the capital "O", as wide as a "C"."""
    big_o, o_ends, o_flags, o_width = src.points('O', weight)
    big_c, _, _, c_width = src.points('C', weight)
    up, level = strokes(upright(big_o, slant), o_ends, o_flags)
    _, oy0, _, oy1 = box(big_o)
    want_w = box(upright(big_c, slant))[2] - box(upright(big_c, slant))[0]

    def fitted(w):
        c, ends, flags, _ = turned(plain, w)
        x0, y0, x1, y1 = box(c)
        kx, ky = want_w / (x1 - x0), (oy1 - oy0) / (y1 - y0)
        return [((x - x0) * kx, (y - y0) * ky + oy0) for x, y in c], ends, flags

    wx = search(lambda w: strokes(*fitted(w))[0], up, 1, 1000)
    wy = search(lambda w: strokes(*fitted(w))[1], level, 1, 1000)
    across, ends, flags = fitted(wx)
    along, _, _ = fitted(wy)
    # The round side of the letter is on the right now: it gets the margin that the "C" has on its round left.
    o_box, c_box = box(upright(big_o, slant)), box(upright(big_c, slant))
    left, width = c_width + (o_box[0] + o_box[2] - o_width) - c_box[2], c_width
    coords = [(across[i][0] + left, along[i][1]) for i in range(len(across))]
    got = strokes(coords, ends, flags)
    print(f'  capital at {weight}: upright strokes from "e" {wx}, level ones from "e" {wy}; "O" has {up:.0f} and {level:.0f}, it has {got[0]:.0f} and {got[1]:.0f}')
    return [(x + y * slant, y) for x, y in coords], ends, flags, width


def upright(coords, slant):
    return [(x - y * slant, y) for x, y in coords]


def glyph(coords, ends, flags):
    g = Glyph()
    g.numberOfContours = len(ends)
    g.coordinates = GlyphCoordinates([(round(x), round(y)) for x, y in coords])
    g.endPtsOfContours = ends
    g.flags = bytearray(flags)
    g.program = Program()
    g.program.fromBytecode(b'')
    return g


def build(style):
    src, plain = Source(style), Source('normal')
    base = src.font
    slant = base['hhea'].caretSlopeRun / base['hhea'].caretSlopeRise if style == 'italic' else 0
    print(style)
    light = {SMALL: small(src, plain, LIGHT, slant), CAPITAL: capital(src, plain, LIGHT, slant)}
    heavy = {SMALL: small(src, plain, HEAVY, slant), CAPITAL: capital(src, plain, HEAVY, slant)}

    order = ['.notdef', SMALL, CAPITAL]
    fb = FontBuilder(base['head'].unitsPerEm, isTTF=True)
    fb.setupGlyphOrder(order)
    fb.setupCharacterMap({0x0259: SMALL, 0x018F: CAPITAL})
    empty = Glyph()
    empty.numberOfContours = 0
    fb.setupGlyf({'.notdef': empty, **{n: glyph(*light[n][:3]) for n in light}})
    fb.setupHorizontalMetrics({'.notdef': (300, 0), **{n: (round(light[n][3]), fb.font['glyf'][n].xMin) for n in light}})
    h, o = base['hhea'], base['OS/2']
    # The same line box as the font it stands in for: a word with a schwa must not be taller than one without.
    fb.setupHorizontalHeader(ascent=h.ascent, descent=h.descent, lineGap=h.lineGap, caretSlopeRise=h.caretSlopeRise, caretSlopeRun=h.caretSlopeRun)
    sub = 'Italic' if style == 'italic' else 'Regular'
    fb.setupNameTable({
        'copyright': str(base['name'].getDebugName(0)) + '. The two letters of this font are its "e", turned.',
        'familyName': FAMILY, 'styleName': sub, 'uniqueFontIdentifier': f'1.000;SunsetSchwa-{sub}', 'fullName': f'{FAMILY} {sub}', 'version': 'Version 1.000',
        'psName': f'SunsetSchwa-{sub}',
        'licenseDescription': 'This Font Software is licensed under the SIL Open Font License, Version 1.1. This license is available with a FAQ at: https://openfontlicense.org',
        'licenseInfoURL': 'https://openfontlicense.org',
    })
    fb.setupOS2(version=4, sTypoAscender=o.sTypoAscender, sTypoDescender=o.sTypoDescender, sTypoLineGap=o.sTypoLineGap, usWinAscent=o.usWinAscent, usWinDescent=o.usWinDescent,
                sxHeight=o.sxHeight, sCapHeight=o.sCapHeight, fsSelection=o.fsSelection | (style == 'italic'), usWeightClass=400, usWidthClass=o.usWidthClass, fsType=0)
    fb.font['head'].macStyle = 2 if style == 'italic' else 0
    fb.setupPost(italicAngle=base['post'].italicAngle)
    fb.setupFvar([('wght', LIGHT, LIGHT, HEAVY, 'Weight')], [])
    # The way from 400 to 1000 bends as in the source.
    fb.font['avar'] = base['avar']
    side = {k: v for k, v in base['avar'].segments['wght'].items() if k >= 0}
    fb.font['avar'].segments = {'wght': {-1.0: -1.0, **side}}
    variations = {}
    for name in light:
        a, b = light[name], heavy[name]
        moves = [(round(q[0]) - round(p[0]), round(q[1]) - round(p[1])) for p, q in zip(a[0], b[0])]
        moves += [(0, 0), (round(b[3]) - round(a[3]), 0), (0, 0), (0, 0)]
        variations[name] = [TupleVariation({'wght': (0, 1, 1)}, moves)]
    fb.setupGvar(variations)
    font = fb.font
    font['gasp'], font['prep'] = base['gasp'], base['prep']
    # The same input gives the same file, whenever it is built.
    font.recalcTimestamp = False
    font['head'].created = font['head'].modified = base['head'].modified
    font.flavor = 'woff2'
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f'sunset-schwa-{style}.woff2'
    font.save(path)
    print(f'  {path.relative_to(ROOT)}: {path.stat().st_size} bytes')


for s in ('normal', 'italic'):
    build(s)
