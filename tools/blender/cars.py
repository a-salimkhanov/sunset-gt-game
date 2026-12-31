"""Builds the eight cars. Run through tools/blender/build.sh.

    blender -b --factory-startup --python-exit-code 1 --python cars.py -- <models dir> <blend dir> [preview dir] [car...]

Box, wheelbase, track and wheels come from src/data/cars/<id>.json; everything else is drawn here.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import carkit as k  # noqa: E402
from carkit import chamfer, inset, ngon, rect  # noqa: E402


def spec(name, **c):
    """Shape parameters plus the dimensions the physics uses."""
    with open(os.path.join(HERE, '../../src/data/cars', name + '.json')) as f:
        d = json.load(f)
    b = d['body']
    c.update(
        front=round(b['centerZ'] + b['length'] / 2, 4), rear=round(b['centerZ'] - b['length'] / 2, 4), width=b['width'], height=b['height'],
        wheelbase=d['wheelbase'], radius=d['wheel']['radius'], tire_width=d['wheel']['width'],
        track_f=d['suspension']['front']['track'], track_r=d['suspension']['rear']['track'],
    )
    return c


def begin(c):
    s, b = k.Shell(c), k.Builder()
    s.add(b)
    return s, b


def end(b, c):
    b.build('body')
    n = k.wheels(c)
    print(f'     body {b.triangles()}, wheels {n}: {b.stats()}')


def door(b, s, z0, z1, y, slant=0.0):
    """Shut lines round one door."""
    k.line_v(b, s, z0, y)
    k.line_v(b, s, z1, y, slant=slant)
    k.line_h(b, s, z0, z1, y)


def lamp(b, s, region, mat='lamp', depth=0.05, lens=True, bezel=0.012, surf='shell', **kw):
    """A lamp sunk into the body behind clear glass, with a dark gap around it."""
    if bezel:
        b.repaint(surf, inset(region, -bezel), 'trim')
    b.pocket(surf, region, depth, mat, wall=kw.pop('wall', 'chrome'), lens=lens, **kw)


def nori():
    """Tiny tall city hatch: upright glass, round lamps, contrasting roof, wheels at the corners."""
    c = spec(
        'nori', rim_ratio=0.68, spokes=6, spoke_out=0.24, spoke_in=0.42, dish=0.022, hub=0.3,
        front_sweep=0.115, rear_sweep=0.07, flare=0.022, arch_gap=0.04, sweep_pow=2.0,
        stations=[0.5, 0.0, -0.5],
        sill=[(-1.63, 0.33), (-1.4, 0.19), (1.4, 0.18), (1.67, 0.2)],
        belt=[(-1.63, 0.86), (-1.45, 0.885), (0.0, 0.865), (0.95, 0.85), (1.2, 0.81), (1.45, 0.745), (1.67, 0.7)],
        plan=[(-1.63, 0.95), (-1.2, 0.985), (-0.5, 0.97), (0.6, 0.97), (1.14, 0.985), (1.67, 0.92)],
        crown=[(-1.63, 0.0), (-1.4, 0.02), (0.9, 0.035), (1.3, 0.045), (1.67, 0.0)],
        rows=[dict(inset=0.03, y=0.19, mat='trim'), dict(inset=0.0, y=0.3), dict(inset=0.0, y=0.52), dict(inset=0.012, y=0.7), dict(inset=0.06, y=0.86)],
        nose=[dict(y=0.19, back=0.035), dict(y=0.3, back=0.0), dict(y=0.46, back=0.0), dict(y=0.62, back=0.02), dict(y=0.715, back=0.065)],
        tail=[dict(y=0.32, back=0.035), dict(y=0.4, back=0.0), dict(y=0.54, back=0.0), dict(y=0.72, back=0.02), dict(y=0.87, back=0.05)],
        cabin=dict(cowl=0.98, screen_bow=0.08, roof_front=0.5, roof_mid=-0.3, roof_rear=-1.36, tail=-1.53, base_half=0.635, roof_half=0.545, roof_y=1.46, roof_rear_y=1.43,
                   c_pillar=0.1, a_pillar=0.045, rear_base=0.97, rear_narrow=0.97, front_narrow=0.97, rail=0.045, roof_mat='white', seat_x=0.29, head_z=-0.12, head_y=1.36, mirror_back=0.16, rear_bow=0.03, a_frame=0.035),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    lamp(b, s, ngon(s.n(0.74), 0.575, 0.088, 10), 'lamp_round', depth=0.055, wall='chrome', bezel=0.016)
    b.repaint('shell', rect(s.n(0.62), s.n(0.94), 0.405, 0.45), 'amber', picture=True)
    b.pocket('shell', chamfer(rect(-s.n(0.42), s.n(0.42), 0.555, 0.605), 0.012), 0.03, 'grille')
    b.pocket('shell', chamfer(rect(-s.n(0.6), s.n(0.6), 0.235, 0.33), 0.03), 0.05, 'mesh')
    k.plate(b, c['front'] + 0.006, 0.42, True, w=0.165, h=0.05)
    # Tail: tall lamps in the corners, hatch down to the bumper.
    for y0, y1, m in ((0.66, 0.83, 'tail'), (0.605, 0.655, 'amber'), (0.55, 0.6, 'reverse')):
        b.repaint('shell', rect(s.t(1.0) - 0.05, s.t(0.76), y0, y1), m, picture=True)
    k.plate(b, c['rear'] - 0.004, 0.5, False, w=0.165, h=0.05)
    b.decal('shell', rect(s.t(0.7), s.t(-0.7) + 9, 0.585, 0.594), 'trim')
    k.badge(b, s, 0.62, 0.2, 0.64, 0.7)
    door(b, s, 0.74, -0.42, 0.25)
    k.handle(b, s, -0.2, 0.735, 'chrome')
    k.fuel_cap(b, s, -1.02, 0.72, 0.06)
    b.decal('shell', rect(s.z(0.8), s.z(-0.8), 0.44, 0.475), 'trim', lift=0.008)
    k.deck_line(b, 1.05, 0.56)
    k.deck_side(b, (0.585, 1.05), (0.56, 1.52))
    b.tube((0.36, 0.235, c['rear'] + 0.07), 0.026, 0.2, 'chrome')
    end(b, c)


def piko():
    """Front-wheel-drive hot hatch: short nose, tall cabin, upright tail with a roof spoiler."""
    c = spec(
        'piko', rim_ratio=0.7, spokes=8, spoke_out=0.12, spoke_in=0.28, dish=0.03,
        front_sweep=0.24, rear_sweep=0.16, flare=0.024,
        stations=[1.72, 0.55, 0.0, -0.55, -1.7],
        sill=[(-1.91, 0.36), (-1.5, 0.2), (1.5, 0.2), (1.95, 0.24)],
        belt=[(-1.91, 0.9), (-1.7, 0.94), (0.0, 0.91), (0.95, 0.885), (1.3, 0.815), (1.54, 0.735), (1.95, 0.7)],
        plan=[(-1.91, 0.93), (-1.3, 0.975), (-0.5, 0.985), (0.8, 0.985), (1.4, 0.97), (1.95, 0.9)],
        crown=[(-1.91, 0.02), (0.9, 0.045), (1.6, 0.045), (1.95, 0.0)],
        rows=[dict(inset=0.03, y=0.2, mat='trim'), dict(inset=0.0, y=0.33), dict(inset=0.002, y=0.55), dict(inset=0.018, y=0.72), dict(inset=0.075, y=0.9)],
        nose=[dict(y=0.22, back=0.05), dict(y=0.33, back=0.0), dict(y=0.5, back=0.0), dict(y=0.62, back=0.05), dict(y=0.72, back=0.13)],
        tail=[dict(y=0.35, back=0.05), dict(y=0.42, back=0.0), dict(y=0.54, back=0.0), dict(y=0.74, back=0.05), dict(y=0.93, back=0.12)],
        cabin=dict(cowl=1.0, screen_bow=0.1, roof_front=0.32, roof_mid=-0.3, roof_rear=-1.36, tail=-1.76, base_half=0.755, roof_half=0.585, roof_y=1.4, roof_rear_y=1.365,
                   c_pillar=0.17, a_pillar=0.05, rear_base=0.94, rear_narrow=0.95, rail=0.04, head_z=-0.2, b_rake=-0.05),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    # Face: big swept lamps, body-coloured slot above a wide lower intake with fog lamps.
    a0, a1 = s.n(0.54), s.n(1.0) + 0.16
    lamp(b, s, [(a0, 0.555), (a1 - 0.05, 0.6), (a1, 0.705), (a0 + 0.03, 0.665)], depth=0.06)
    b.repaint('shell', [(s.n(1.0) - 0.06, 0.505), (a1 - 0.02, 0.53), (a1 - 0.02, 0.575), (s.n(1.0) - 0.06, 0.545)], 'amber', picture=True)
    b.pocket('shell', chamfer(rect(-s.n(0.46), s.n(0.46), 0.565, 0.64), 0.02), 0.045, 'mesh')
    b.pocket('shell', chamfer(rect(-s.n(0.6), s.n(0.6), 0.26, 0.4), 0.03), 0.07, 'grille')
    b.repaint('shell', ngon(s.n(0.83), 0.33, 0.055, 8), 'lamp_round', picture=True)
    k.plate(b, c['front'] + 0.006, 0.45, True)
    # Tail: tall lamps beside the hatch.
    e0, e1 = s.t(1.0) - 0.07, s.t(0.74)
    for y0, y1, m in ((0.73, 0.87, 'tail'), (0.665, 0.725, 'amber'), (0.6, 0.66, 'reverse')):
        b.repaint('shell', rect(e0, e1, y0, y1), m, picture=True)
    b.decal('shell', rect(s.t(0.7), s.t(0.0), 0.56, 0.569), 'trim')
    k.badge(b, s, 0.62, 0.24, 0.59, 0.64)
    b.pocket('shell', rect(s.t(0.62), s.t(0.0) + 1, 0.365, 0.42), 0.03, 'trim')
    k.plate(b, c['rear'] + 0.012, 0.7, False, lean=0.03)
    # Side: one long door, rubbing strip, spoiler on the roof edge.
    door(b, s, 0.72, -0.5, 0.26, slant=0.04)
    k.handle(b, s, -0.27, 0.77)
    k.fuel_cap(b, s, -1.2, 0.75, 0.07)
    b.decal('shell', rect(s.z(0.8), s.z(-0.8), 0.45, 0.49), 'trim', lift=0.009)
    k.deck_line(b, 1.12, 0.62)
    k.deck_side(b, (0.66, 1.12), (0.6, 1.7))
    k.wing(b, -1.57, -1.33, 1.372, 0.53, t=0.026, rise=-0.004)
    b.tube((0.44, 0.31, c['rear'] + 0.1), 0.036, 0.2, 'chrome')
    end(b, c)


def tarn():
    """Light open two-seater: oval mouth, round lamps, windscreen hoop, visible cockpit."""
    c = spec(
        'tarn', rim_ratio=0.68, spokes=8, spoke_out=0.09, spoke_in=0.3, dish=0.035, hub=0.24,
        front_sweep=0.36, rear_sweep=0.3, flare=0.034, sweep_pow=2.0, smooth=46,
        stations=[1.75, 0.5, 0.0, -0.5, -1.75],
        sill=[(-1.975, 0.34), (-1.5, 0.18), (1.5, 0.17), (1.975, 0.2)],
        belt=[(-1.975, 0.72), (-1.7, 0.795), (-1.135, 0.835), (-0.5, 0.79), (0.2, 0.775), (0.8, 0.79), (1.135, 0.785), (1.5, 0.715), (1.975, 0.6)],
        plan=[(-1.975, 0.86), (-1.5, 0.95), (-1.1, 0.97), (-0.2, 0.94), (0.5, 0.945), (1.135, 0.97), (1.6, 0.92), (1.975, 0.8)],
        crown=[(-1.975, 0.0), (-1.5, 0.03), (-0.6, 0.035), (0.6, 0.06), (1.2, 0.065), (1.7, 0.045), (1.975, 0.0)],
        rows=[dict(inset=0.05, y=0.18), dict(inset=0.012, y=0.31), dict(inset=0.0, y=0.5), dict(inset=0.03, y=0.67), dict(inset=0.13, y=0.8)],
        nose=[dict(y=0.19, back=0.09), dict(y=0.29, back=0.015), dict(y=0.42, back=0.0), dict(y=0.54, back=0.04), dict(y=0.625, back=0.13)],
        tail=[dict(y=0.33, back=0.08), dict(y=0.42, back=0.01), dict(y=0.53, back=0.0), dict(y=0.65, back=0.03), dict(y=0.745, back=0.1)],
        cabin=dict(cowl=0.6, screen_bow=0.12, roof_front=0.2, roof_mid=-0.4, roof_rear=-0.8, tail=-0.8, base_half=0.69, roof_half=0.56, roof_y=1.23, seat_x=0.33, head_z=-0.34, head_y=1.2),
    )
    s, b = begin(c)
    roadster(b, c, s)
    # Face: smiling oval intake, round lamps under glass on the front wings.
    b.pocket('shell', chamfer(rect(-s.n(0.5), s.n(0.5), 0.27, 0.42), [0.05] * 4), 0.08, 'mesh')
    b.pocket('deck', ngon(0.53, 1.6, 0.1, 10, ry=0.125), 0.075, 'lamp_round', wall='chrome', inward=(0, -0.75, -0.66), lens=True, shrink=0.1)
    b.repaint('shell', chamfer(rect(s.n(0.74), s.n(0.98), 0.43, 0.48), 0.015), 'amber', picture=True)
    k.plate(b, c['front'] - 0.004, 0.225, True, w=0.2, h=0.045)
    # Tail: pairs of round lamps, chrome bumper strip.
    for t, m in ((0.86, 'tail_round'), (0.62, 'tail_round')):
        lamp(b, s, ngon(s.t(t), 0.6, 0.052, 8), m, depth=0.02, bezel=0.01, wall='trim', lens=False, shrink=0.0)
    b.repaint('shell', ngon(s.t(0.44), 0.6, 0.03, 8), 'reverse', picture=True)
    b.decal('shell', rect(s.t(0.95), s.t(0.0) + 1, 0.455, 0.475), 'chrome', lift=0.012)
    k.badge(b, s, 0.34, 0.06, 0.61, 0.66)
    k.plate(b, c['rear'] - 0.004, 0.535, False, w=0.2, h=0.045)
    door(b, s, 0.5, -0.46, 0.25, slant=0.05)
    k.handle(b, s, -0.26, 0.68, 'chrome')
    b.pocket('shell', [(s.z(0.8), 0.44), (s.z(0.62), 0.44), (s.z(0.66), 0.55), (s.z(0.8), 0.55)], 0.03, 'mesh')
    k.deck_line(b, 0.76, 0.58)
    k.deck_side(b, (0.6, 0.76), (0.4, 1.82))
    k.deck_line(b, -1.15, 0.52)
    k.deck_side(b, (0.52, -1.78), (0.53, -1.15))
    for x in (0.36, 0.46):
        b.tube((x, 0.27, c['rear'] + 0.17), 0.03, 0.2, 'chrome')
    end(b, c)


def roadster(b, c, s):
    """Open cockpit: screen with a frame, deep tub, two seats, roll hoops, folded roof."""
    g = c['cabin']
    z0, z1, half = g['cowl'], g['tail'], g['base_half']
    k.tub(b, c, s, [(0, z0 + 0.05), (half * 0.55, z0 + 0.02), (half * 0.93, z0 - 0.08), (half * 0.96, z1 + 0.12), (half * 0.8, z1), (0, z1)], 0.3)
    # Upholstered edge around the opening.
    rim = [(half * 0.93, z0 - 0.08), (half * 0.96, z1 + 0.12), (half * 0.8, z1), (0, z1)]
    b.inside = lambda m: (m[0], -5, m[2])
    for (xa, za), (xb, zb) in zip(rim, rim[1:]):
        ya, yb = s.deck_y(za, xa), s.deck_y(zb, xb)
        o = 0.035
        b.poly([(xa, ya + 0.008, za), (xb, yb + 0.008, zb), (xb + (o if zb > z1 else 0), yb + 0.004, zb - (0 if zb > z1 else o)), (xa + (o if za > z1 else 0), ya + 0.004, za - (0 if za > z1 else o))], 'trim')
    # Screen: a bent hoop of flat bars with glass between.
    low, high = (half * 0.95, s.deck_y(z0, half * 0.95) - 0.01, z0), (g['roof_half'], g['roof_y'] - 0.02, g['roof_front'])
    bow = g['screen_bow']

    def at(u, v):
        e = k.mix(low, high, v)
        q = 1 - u * u
        return (e[0] * u, e[1] + q * k.lerp(s.deck_y(z0 + bow, 0) - 0.01 - low[1], 0.02, v), e[2] + q * k.lerp(bow, bow * 0.7, v))
    n = k.unit(k.newell([at(0, 0), at(0.6, 0), at(0.6, 1), at(0, 1)]))
    n = n if n[2] > 0 else tuple(-v for v in n)
    U = (0.0, 0.4, 0.75, 0.93)
    b.inside = lambda m: (0, 0.5, -1)
    b.grid([[at(u, v) for u in U] for v in (0.05, 0.93)], 'glass', grp='screen')
    frame = [[at(u, v) for u in (*U[:-1], 1.0)] for v in (0.93, 1.0)]
    post = [[at(u, v) for u in (0.93, 1.0)] for v in (0, 0.5, 1.0)]
    sill = [[at(u, v) for u in U] for v in (0.0, 0.05)]
    for rows, mat in ((frame, 'paint'), (post, 'paint'), (sill, 'trim')):
        back = [[k.add(p, n, -0.035) for p in r] for r in rows]
        b.inside = lambda m: (0, 0.5, -1)
        b.grid([[k.add(p, n, 0.004) for p in r] for r in rows], mat, grp='bar')
        b.inside = lambda m: (0, 0.9, 3)
        b.grid(back, 'interior', grp='bar')
    b.inside = lambda m: (m[0], 0, m[2])
    b.grid([[k.add(p, n, d) for p in frame[1]] for d in (0.004, -0.035)], 'paint')
    b.inside = lambda m: (0, m[1], m[2])
    b.grid([[k.add(r[1], n, d) for r in post] for d in (0.004, -0.035)], 'paint')
    c2 = dict(c, cabin=dict(g, roof_mid=-0.4))
    k.furnish(b, c2, open_top=True)
    # Passenger seat is the mirror of the driver's; hoops stand behind both.
    x, hz, t = g['seat_x'], g['head_z'] - 0.36, 0.02
    for lo, hi in (((x - 0.17, 0.72, hz - t), (x - 0.13, 1.07, hz + t)), ((x + 0.13, 0.72, hz - t), (x + 0.17, 1.07, hz + t)), ((x - 0.17, 1.07, hz - t), (x + 0.17, 1.11, hz + t))):
        b.box(lo, hi, 'chrome', skip='b' if hi[1] < 1.1 else '')
    y = s.deck_y(z1 - 0.1, 0)
    b.hexa([(-0.001, y - 0.04, z1 - 0.3), (half * 0.86, y - 0.05, z1 - 0.24), (half * 0.9, y - 0.05, z1 + 0.0), (-0.001, y - 0.04, z1 + 0.0)],
           [(-0.001, y + 0.05, z1 - 0.24), (half * 0.78, y + 0.03, z1 - 0.2), (half * 0.8, y + 0.03, z1 - 0.02), (-0.001, y + 0.05, z1 - 0.02)], 'trim', skip='br')
    mz = z0 - 0.17
    k.mirror(b, c['width'] / 2 - 0.13, s.deck_y(mz, 9) + 0.03, mz, w=0.15, h=0.1)
    b.box((-0.09, g['roof_y'] - 0.12, g['roof_front'] + 0.01), (0.09, g['roof_y'] - 0.065, g['roof_front'] + 0.035), 'interior', single=True)
    for x0, x1 in ((0.52, 0.06), (0.02, -0.42)):
        q = [k.add(k.mix(at(abs(xx) / low[0], 0), at(abs(xx) / low[0], 1), v), n, 0.012) for xx, v in ((x0, 0.05), (x1, 0.13), (x1, 0.165), (x0, 0.09))]
        q = [(xx, p[1], p[2]) for xx, p in zip((x0, x1, x1, x0), q)]
        b.inside = lambda m: (0, 0.5, -1)
        b.poly(q, 'trim', single=True)
    b.inside = k.body_inside


def vela():
    """Rear-wheel-drive coupe: long nose, cabin set back, short deck."""
    c = spec(
        'vela', rim_ratio=0.75, spokes=5, spoke_out=0.13, spoke_in=0.4, dish=0.045, caliper='caliper',
        front_sweep=0.42, rear_sweep=0.24, flare=0.034,
        stations=[1.95, 0.6, 0.0, -0.55, -1.95],
        sill=[(-2.22, 0.36), (-1.75, 0.19), (1.7, 0.18), (2.22, 0.2)],
        belt=[(-2.22, 0.86), (-1.98, 0.905), (-1.27, 0.9), (0.0, 0.84), (0.75, 0.825), (1.27, 0.772), (1.48, 0.69), (1.62, 0.615), (2.22, 0.56)],
        plan=[(-2.22, 0.9), (-1.7, 0.96), (-1.2, 0.975), (-0.2, 0.955), (0.6, 0.955), (1.27, 0.975), (1.8, 0.93), (2.22, 0.82)],
        crown=[(-2.22, 0.015), (-1.2, 0.03), (0.75, 0.05), (1.5, 0.055), (2.0, 0.03), (2.22, 0.0)],
        rows=[dict(inset=0.035, y=0.18), dict(inset=0.0, y=0.32), dict(inset=0.012, y=0.5), dict(inset=0.03, y=0.68), dict(inset=0.115, y=0.86)],
        nose=[dict(y=0.17, back=0.08), dict(y=0.28, back=0.01), dict(y=0.4, back=0.0), dict(y=0.49, back=0.05), dict(y=0.585, back=0.17)],
        tail=[dict(y=0.35, back=0.07), dict(y=0.42, back=0.0), dict(y=0.55, back=0.0), dict(y=0.74, back=0.03), dict(y=0.885, back=0.08)],
        cabin=dict(cowl=0.72, screen_bow=0.13, roof_front=-0.02, roof_mid=-0.36, roof_rear=-0.86, tail=-1.62, base_half=0.74, roof_half=0.53, roof_y=1.27, roof_rear_y=1.24,
                   c_pillar=0.2, a_pillar=0.05, rear_base=0.8, rear_narrow=0.9, pillar='paint_dark', side_mat='paint', rail=0.04, head_z=-0.36),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    # Face: slim swept lamps, one wide mouth.
    a0, a1 = s.n(0.58), s.n(1.0) + 0.27
    lamp(b, s, [(a0, 0.432), (a1 - 0.06, 0.515), (a1, 0.585), (a0 + 0.05, 0.505)], depth=0.055)
    b.pocket('shell', chamfer(rect(-s.n(0.66), s.n(0.66), 0.205, 0.35), 0.03), 0.08, 'mesh')
    b.pocket('shell', chamfer(rect(s.n(0.76), s.n(0.98), 0.225, 0.335), 0.02), 0.04, 'grille')
    b.decal('shell', rect(s.n(0.8), s.n(0.95), 0.352, 0.382), 'amber', picture=True)
    # Tail: full-width dark band with lamps in it.
    r0 = s.t(1.0) - 0.05
    b.repaint('shell', rect(r0, s.t(0.0) + 1, 0.63, 0.77), 'trim')
    b.repaint('shell', rect(r0 + 0.015, s.t(0.72), 0.645, 0.755), 'tail', picture=True)
    b.repaint('shell', rect(s.t(0.69), s.t(0.53), 0.645, 0.755), 'tail', picture=True)
    b.repaint('shell', rect(s.t(0.5), s.t(0.42), 0.645, 0.755), 'reverse', picture=True)
    k.badge(b, s, 0.36, 0.06, 0.79, 0.84)
    b.pocket('shell', rect(s.t(0.78), s.t(0.0) + 1, 0.362, 0.42), 0.05, 'trim')
    k.plate(b, c['front'] + 0.004, 0.395, True)
    k.plate(b, c['rear'] - 0.004, 0.52, False)
    door(b, s, 0.62, -0.6, 0.24, slant=0.05)
    k.handle(b, s, -0.38, 0.72)
    k.fuel_cap(b, s, -1.25, 0.77, 0.06)
    # Side vent behind the front wheel, ducktail, twin pipes, bonnet vents.
    b.pocket('shell', [(s.z(0.86), 0.47), (s.z(0.7), 0.5), (s.z(0.74), 0.61), (s.z(0.86), 0.61)], 0.035, 'grille')
    k.ducktail(b, s, -2.12, -1.93, 0.05, 0.62)
    for x in (0.43, 0.53):
        b.tube((x, 0.3, c['rear'] + 0.15), 0.038, 0.2, 'chrome')
    b.pocket('deck', chamfer(rect(0.2, 0.46, 1.02, 1.2), 0.03), 0.03, 'grille')
    k.deck_line(b, 0.86, 0.66)
    k.deck_side(b, (0.69, 0.86), (0.5, 1.98))
    k.deck_line(b, -1.7, 0.6)
    end(b, c)


def fjell():
    """All-wheel-drive sedan: boxy, tall, scooped bonnet and a proper wing."""
    c = spec(
        'fjell', rim_ratio=0.74, spokes=7, spoke_out=0.09, spoke_in=0.25, dish=0.02, caliper='caliper',
        front_sweep=0.24, rear_sweep=0.16, flare=0.036, flare_reach=1.3,
        stations=[2.02, 0.75, 0.2, -0.35, -1.98],
        sill=[(-2.19, 0.37), (-1.75, 0.2), (1.75, 0.2), (2.23, 0.22)],
        belt=[(-2.19, 0.95), (-1.98, 0.975), (-1.3, 0.97), (0.0, 0.93), (0.9, 0.905), (1.6, 0.845), (2.0, 0.775), (2.23, 0.72)],
        plan=[(-2.19, 0.94), (-1.6, 0.965), (-0.5, 0.965), (0.9, 0.965), (1.6, 0.96), (2.23, 0.92)],
        crown=[(-2.19, 0.01), (-1.3, 0.02), (0.9, 0.04), (1.8, 0.035), (2.23, 0.0)],
        rows=[dict(inset=0.025, y=0.2, mat='trim'), dict(inset=0.0, y=0.34), dict(inset=0.0, y=0.56), dict(inset=0.015, y=0.76), dict(inset=0.085, y=0.93)],
        nose=[dict(y=0.2, back=0.05), dict(y=0.33, back=0.0), dict(y=0.52, back=0.0), dict(y=0.64, back=0.04), dict(y=0.735, back=0.1)],
        tail=[dict(y=0.36, back=0.05), dict(y=0.44, back=0.0), dict(y=0.58, back=0.0), dict(y=0.8, back=0.03), dict(y=0.965, back=0.07)],
        cabin=dict(cowl=0.88, screen_bow=0.11, roof_front=0.2, roof_mid=-0.17, roof_rear=-0.92, tail=-1.42, base_half=0.755, roof_half=0.575, roof_y=1.42, roof_rear_y=1.385,
                   c_pillar=0.09, a_pillar=0.05, quarter=0.68, rear_base=0.9, rear_narrow=0.94, rail=0.04, head_z=-0.2),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    # Face: square twin lamps, deep intake with an intercooler, big fog lamps.
    a0, a1 = s.n(0.53), s.n(1.0) + 0.05
    lamp(b, s, [(a0, 0.56), (a1, 0.585), (a1, 0.695), (a0, 0.675)], depth=0.06)
    b.repaint('shell', [(a1 + 0.022, 0.587), (a1 + 0.13, 0.597), (a1 + 0.13, 0.69), (a1 + 0.022, 0.695)], 'amber', picture=True)
    b.pocket('shell', chamfer(rect(-s.n(0.49), s.n(0.49), 0.56, 0.665), 0.015), 0.05, 'mesh')
    b.pocket('shell', chamfer(rect(-s.n(0.56), s.n(0.56), 0.24, 0.43), 0.03), 0.09, 'grille')
    b.repaint('shell', ngon(s.n(0.79), 0.335, 0.075, 8), 'lamp_round', picture=True)
    # Tail
    r0 = s.t(1.0) - 0.06
    b.repaint('shell', rect(r0, s.t(0.6), 0.76, 0.85), 'tail', picture=True)
    b.repaint('shell', rect(r0, s.t(0.82), 0.68, 0.755), 'amber', picture=True)
    b.repaint('shell', rect(s.t(0.815), s.t(0.6), 0.68, 0.755), 'reverse', picture=True)
    b.pocket('shell', rect(s.t(0.75), s.t(0.0) + 1, 0.37, 0.435), 0.05, 'trim')
    k.badge(b, s, 0.52, 0.2, 0.85, 0.9)
    k.plate(b, c['front'] + 0.006, 0.49, True)
    k.plate(b, c['rear'] + 0.008, 0.72, False, lean=0.02)
    door(b, s, 0.78, -0.16, 0.26)
    door(b, s, -0.16, -0.95, 0.26, slant=0.12)
    k.handle(b, s, 0.05, 0.79)
    k.handle(b, s, -0.66, 0.79)
    k.fuel_cap(b, s, -1.45, 0.83, 0.07)
    k.deck_line(b, 1.0, 0.68)
    k.deck_side(b, (0.72, 1.0), (0.66, 2.0))
    # Low, wide scoop with an open mouth, wing on two posts, one big pipe.
    y0, y1 = s.deck_y(1.45, 0.1), s.deck_y(1.02, 0.1)
    b.inside = lambda m: (0, 0.5, 1.2)
    lip, tail, w0, w1 = y0 + 0.058, y1 + 0.004, 0.24, 0.29
    b.poly([(0, lip, 1.42), (w0, lip, 1.42), (w1, tail, 1.02), (0, tail, 1.02)], 'paint', grp='scoop')
    b.poly([(w0, lip, 1.42), (w0 + 0.05, y0 - 0.02, 1.42), (w1 + 0.03, y1 - 0.02, 1.02), (w1, tail, 1.02)], 'paint', grp='scoop')
    b.inside = lambda m: (0, m[1], 0)
    b.poly([(0, y0 - 0.02, 1.4), (w0 + 0.04, y0 - 0.02, 1.4), (w0 - 0.012, lip - 0.01, 1.4), (0, lip - 0.01, 1.4)], 'mesh', uv=[(0.5, 0), (1, 0), (1, 0.5), (0.5, 0.5)])
    b.inside = k.body_inside
    b.pocket('deck', rect(0.4, 0.58, 1.12, 1.28), 0.025, 'grille')
    k.wing(b, -2.15, -1.9, 1.15, 0.71, t=0.032, rise=0.012, plates=(0.02, 0.1), post=(0.55, 0.045, 0.95, -2.06, -1.92, 'paint'))
    b.tube((0.47, 0.315, c['rear'] + 0.1), 0.052, 0.22, 'chrome')
    end(b, c)


def corvo():
    """Mid-engined wedge: screen far forward, buttresses over a louvred engine cover, big side intakes."""
    c = spec(
        'corvo', rim_ratio=0.76, spokes=5, spoke_out=0.055, spoke_in=0.12, split=0.17, dish=0.05, caliper='caliper',
        front_sweep=0.36, rear_sweep=0.18, flare=(0.03, 0.036), smooth=34,
        stations=[1.8, 0.6, 0.1, -0.45, -1.8],
        sill=[(-2.15, 0.34), (-1.62, 0.27), (-1.2, 0.16), (1.7, 0.14), (2.15, 0.14)],
        belt=[(-2.15, 0.82), (-1.9, 0.86), (-1.25, 0.85), (-0.5, 0.79), (0.3, 0.74), (0.85, 0.72), (1.1, 0.725), (1.35, 0.71), (1.72, 0.585), (2.15, 0.43)],
        plan=[(-2.15, 0.94), (-1.6, 0.975), (-1.1, 0.975), (-0.2, 0.93), (0.6, 0.93), (1.25, 0.965), (1.75, 0.91), (2.15, 0.8)],
        crown=[(-2.15, 0.0), (-1.7, 0.01), (0.7, 0.025), (1.1, -0.02), (1.35, -0.03), (1.8, 0.0), (2.15, 0.0)],
        rows=[dict(inset=0.035, y=0.16, mat='trim'), dict(inset=0.0, y=0.27), dict(inset=0.0, y=0.45), dict(inset=0.03, y=0.62), dict(inset=0.12, y=0.8)],
        nose=[dict(y=0.14, back=0.1), dict(y=0.22, back=0.0), dict(y=0.3, back=0.0), dict(y=0.375, back=0.05), dict(y=0.445, back=0.14)],
        tail=[dict(y=0.33, back=0.1), dict(y=0.42, back=0.01), dict(y=0.56, back=0.0), dict(y=0.72, back=0.0), dict(y=0.835, back=0.03)],
        cabin=dict(cowl=0.98, screen_bow=0.17, roof_front=0.14, roof_mid=-0.24, roof_rear=-0.6, tail=-1.62, base_half=0.75, roof_half=0.5, roof_y=1.16, roof_rear_y=1.14,
                   c_pillar=0.5, a_pillar=0.05, rear_base=0.9, rear_narrow=0.98, pillar='paint_dark', side_mat='paint', rail=0.04, seat_x=0.32, head_z=-0.14, head_y=1.09,
                   rear_window=False, corner=[0, 0.06, 0.12, 0], b_rake=-0.12, mirror_back=0.34, rear_mat='paint'),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    # Between the buttresses: an upright-looking rear window and slats over the engine.
    b.repaint('rear', [(-0.34, -0.92), (0.34, -0.92), (0.36, -0.68), (-0.36, -0.68)], 'glass')
    b.pocket('rear', [(-0.4, -1.52), (0.4, -1.52), (0.37, -0.97), (-0.37, -0.97)], 0.035, 'grille', inward=(0, -1, 0))
    # Covered lamps on the wedge, one low mouth.
    lamp(b, s, [(0.44, 1.62), (0.75, 1.5), (0.72, 1.74), (0.5, 1.86)], surf='deck', depth=0.06, inward=(0, -1, -0.35), bezel=0)
    b.pocket('shell', chamfer(rect(-s.n(0.52), s.n(0.52), 0.175, 0.265), 0.02), 0.08, 'mesh')
    b.pocket('shell', chamfer(rect(s.n(0.62), s.n(0.97), 0.175, 0.265), 0.02), 0.06, 'mesh')
    b.repaint('shell', rect(s.n(0.7), s.n(1.0) + 0.03, 0.285, 0.315), 'amber', picture=True)
    b.pocket('deck', chamfer(rect(-0.36, 0.36, 1.32, 1.46), 0.04), 0.045, 'grille')
    # Tail: one dark grille from side to side with round lamps in it.
    b.repaint('shell', rect(s.t(1.0) - 0.02, s.t(0.0) + 1, 0.575, 0.745), 'grille', picture=False)
    for t in (0.84, 0.62):
        lamp(b, s, ngon(s.t(t), 0.66, 0.066, 10), 'tail_round', depth=0.012, bezel=0, lens=False, shrink=0, wall='trim')
    b.repaint('shell', rect(s.t(0.44), s.t(0.33), 0.625, 0.695), 'reverse', picture=True)
    k.badge(b, s, 0.3, 0.06, 0.765, 0.81)
    b.pocket('shell', rect(s.t(0.85), s.t(0.0) + 1, 0.345, 0.43), 0.08, 'grille')
    k.plate(b, c['front'] + 0.002, 0.3, True, w=0.2, h=0.04)
    k.plate(b, c['rear'] - 0.004, 0.5, False, w=0.21, h=0.05)
    door(b, s, 0.7, -0.42, 0.22, slant=0.12)
    k.handle(b, s, -0.24, 0.665, 'paint_dark')
    # Side intake that feeds the engine.
    b.pocket('shell', [(s.z(-0.46), 0.33), (s.z(-0.84), 0.42), (s.z(-0.84), 0.68), (s.z(-0.56), 0.68)], 0.07, 'grille', inward=(-0.8, 0, -0.45), shrink=0.05)
    k.deck_line(b, 1.12, 0.6)
    for x in (0.1, 0.19):
        b.tube((x, 0.385, c['rear'] + 0.0), 0.04, 0.16, 'chrome', 8)
    k.ducktail(b, s, -2.09, -1.95, 0.03, 0.67)
    end(b, c)


def ostra():
    """Big front-engined GT: endless bonnet with a power bulge, thick rear pillars, quad lamps in a dark band."""
    c = spec(
        'ostra', rim_ratio=0.76, spokes=5, spoke_out=0.24, spoke_in=0.42, dish=0.06, hub=0.24,
        front_sweep=0.24, rear_sweep=0.2, flare=0.03,
        stations=[2.12, 0.7, 0.05, -0.6, -2.1],
        sill=[(-2.4, 0.36), (-1.77, 0.28), (-1.3, 0.18), (1.9, 0.18), (2.4, 0.2)],
        belt=[(-2.4, 0.885), (-2.15, 0.925), (-1.39, 0.935), (-0.7, 0.88), (0.0, 0.855), (0.6, 0.85), (1.39, 0.825), (2.0, 0.76), (2.4, 0.685)],
        plan=[(-2.4, 0.9), (-1.8, 0.965), (-1.3, 0.98), (-0.4, 0.95), (0.5, 0.955), (1.39, 0.975), (2.0, 0.955), (2.4, 0.9)],
        crown=[(-2.4, 0.0), (-1.6, 0.02), (0.6, 0.045), (1.6, 0.045), (2.2, 0.025), (2.4, 0.0)],
        bulges=[(0.0, 0.34, 0.55, 2.1, 0.035)],
        rows=[dict(inset=0.03, y=0.19), dict(inset=0.0, y=0.33), dict(inset=0.004, y=0.54), dict(inset=0.03, y=0.74), dict(inset=0.12, y=0.88)],
        nose=[dict(y=0.19, back=0.06), dict(y=0.31, back=0.0), dict(y=0.46, back=0.0), dict(y=0.61, back=0.015), dict(y=0.7, back=0.08)],
        tail=[dict(y=0.35, back=0.06), dict(y=0.43, back=0.0), dict(y=0.58, back=0.0), dict(y=0.76, back=0.015), dict(y=0.9, back=0.05)],
        cabin=dict(cowl=0.58, screen_bow=0.14, roof_front=-0.12, roof_mid=-0.55, roof_rear=-1.0, tail=-1.68, base_half=0.77, roof_half=0.56, roof_y=1.34, roof_rear_y=1.31,
                   c_pillar=0.4, a_pillar=0.05, rear_base=0.86, rear_narrow=0.95, rail=0.045, head_z=-0.5, seat_x=0.37, b_rake=-0.1, corner=[0, 0.04, 0.06, 0], mirror_back=0.22),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    # Face: dark band with two round lamps a side and a chrome bar between them.
    b.pocket('shell', rect(-s.n(0.93), s.n(0.93), 0.475, 0.625), 0.045, 'mesh', shrink=0.0, wall='chrome')
    for t, r in ((0.79, 0.064), (0.56, 0.056)):
        pod(b, s, t, 0.55, r)
    b.box((-0.001, 0.54, c['front'] - 0.035), (0.33, 0.56, c['front'] - 0.012), 'chrome', skip='kr')
    b.repaint('shell', rect(s.n(0.95), s.n(1.0) + 0.09, 0.49, 0.61), 'amber', picture=True)
    b.pocket('shell', chamfer(rect(-s.n(0.62), s.n(0.62), 0.22, 0.32), 0.025), 0.06, 'grille')
    b.repaint('shell', chamfer(rect(s.n(0.72), s.n(0.94), 0.225, 0.31), 0.02), 'lamp', picture=True)
    k.plate(b, c['front'] + 0.005, 0.395, True)
    # Tail: the same band, four round lamps.
    b.repaint('shell', rect(s.t(0.96), s.t(0.0) + 1, 0.6, 0.76), 'trim')
    for t in (0.84, 0.6):
        lamp(b, s, ngon(s.t(t), 0.68, 0.064, 10), 'tail_round', depth=0.014, bezel=0, lens=False, shrink=0, wall='chrome')
    b.repaint('shell', rect(s.t(0.43), s.t(0.34), 0.65, 0.71), 'reverse', picture=True)
    k.badge(b, s, 0.34, 0.06, 0.8, 0.85)
    b.pocket('shell', rect(s.t(0.8), s.t(0.0) + 1, 0.365, 0.425), 0.05, 'trim')
    k.plate(b, c['rear'] - 0.004, 0.68, False, w=0.21, h=0.05)
    door(b, s, 0.52, -0.72, 0.25, slant=0.06)
    k.handle(b, s, -0.48, 0.73, 'chrome')
    k.fuel_cap(b, s, -1.3, 0.8, 0.065)
    b.decal('shell', rect(s.z(0.92), s.z(-0.92), 0.245, 0.262), 'chrome', lift=0.006)
    for z in (0.86, 0.79):
        b.pocket('shell', [(s.z(z), 0.52), (s.z(z - 0.035), 0.52), (s.z(z - 0.02), 0.66), (s.z(z + 0.015), 0.66)], 0.025, 'under')
    k.deck_line(b, 0.76, 0.7)
    k.deck_side(b, (0.74, 0.76), (0.64, 2.2))
    k.deck_line(b, -1.76, 0.66)
    b.pocket('deck', chamfer(rect(-0.2, 0.2, 0.9, 1.02), 0.02), 0.03, 'grille')
    k.ducktail(b, s, -2.31, -2.1, 0.045, 0.66)
    for x in (0.47, 0.57):
        b.tube((x, 0.31, c['rear'] + 0.12), 0.04, 0.2, 'chrome')
    end(b, c)


def pod(b, s, t, y, r):
    """Round lamp standing free in a dark recess."""
    a = s.n(t)
    i = next(j for j, v in enumerate(s.arc[1:]) if a <= v)
    f = (a - s.arc[i]) / (s.arc[i + 1] - s.arc[i])
    p = k.mix(s.ring[i][2], s.ring[i + 1][2], f)
    x, z, n = p[0], p[2] - 0.022, 10
    ring = [(x + kx, y + ky, z) for kx, ky in ngon(0, 0, r, n)]
    b.inside = lambda m: (m[0], m[1], 0)
    b.poly(ring, 'lamp_round', uv=k.frame([(q[0], q[1]) for q in ring], ngon(x, y, r, n)))
    b.inside = k.body_inside


def rook():
    """Racing silhouette car: box flares, splitter, side pipes, wing across the whole tail."""
    c = spec(
        'rook', rim_ratio=0.8, spokes=10, spoke_out=0.05, spoke_in=0.14, dish=0.075, hub=0.24, caliper='caliper',
        front_sweep=0.34, rear_sweep=0.14, flare=(0.085, 0.095), flare_reach=1.24, smooth=32, arch_gap=0.04,
        stations=[1.95, 0.84, 0.4, -0.4, -0.84, -2.0],
        sill=[(-2.31, 0.3), (-1.7, 0.24), (-1.2, 0.1), (1.85, 0.085), (2.31, 0.08)],
        belt=[(-2.31, 0.82), (-2.05, 0.85), (-1.33, 0.86), (-0.75, 0.8), (0.0, 0.755), (0.7, 0.74), (1.1, 0.78), (1.4, 0.78), (1.78, 0.645), (2.31, 0.46)],
        plan=[(-2.31, 0.93), (-1.75, 0.95), (-1.33, 0.915), (-0.85, 0.875), (0.8, 0.875), (1.33, 0.925), (1.8, 0.92), (2.31, 0.84)],
        crown=[(-2.31, 0.0), (-1.7, 0.01), (0.7, 0.03), (1.1, -0.03), (1.4, -0.045), (1.8, 0.0), (2.31, 0.0)],
        rows=[dict(inset=0.01, y=0.09, mat='trim'), dict(inset=0.0, y=0.2), dict(inset=0.004, y=0.44), dict(inset=0.03, y=0.63), dict(inset=0.12, y=0.8)],
        nose=[dict(y=0.09, back=0.02), dict(y=0.2, back=0.0), dict(y=0.32, back=0.0), dict(y=0.42, back=0.05), dict(y=0.485, back=0.16)],
        tail=[dict(y=0.3, back=0.1), dict(y=0.4, back=0.02), dict(y=0.56, back=0.0), dict(y=0.72, back=0.02), dict(y=0.835, back=0.05)],
        cabin=dict(cowl=0.74, screen_bow=0.15, roof_front=0.06, roof_mid=-0.36, roof_rear=-0.82, tail=-1.6, base_half=0.7, roof_half=0.5, roof_y=1.1, roof_rear_y=1.075,
                   c_pillar=0.26, a_pillar=0.045, rear_base=0.84, rear_narrow=0.94, pillar='paint_dark', side_mat='paint', rail=0.045, head_z=-0.3, seat_x=0.32, head_y=1.03, mirror_back=0.3, floor=0.2, blind_rear=True),
    )
    s, b = begin(c)
    k.cabin(b, c, s)
    # Livery first: everything after it cuts through the stripes.
    for surf, z0, z1 in (('deck', 0.85, 2.29), ('roof', -0.9, 0.2)):
        b.repaint(surf, rect(0.07, 0.27, z0, z1), 'stripe')
    # Face: narrow slanted lamps, two huge openings, splitter, canards.
    a0, a1 = s.n(0.6), s.n(1.0) + 0.18
    lamp(b, s, [(a0, 0.355), (a1 - 0.05, 0.42), (a1, 0.505), (a0 + 0.04, 0.415)], depth=0.055, bezel=0)
    b.pocket('shell', chamfer(rect(-s.n(0.56), s.n(0.56), 0.13, 0.31), 0.03), 0.12, 'mesh')
    b.pocket('shell', chamfer(rect(s.n(0.66), s.n(0.99), 0.13, 0.27), 0.03), 0.08, 'grille')
    b.hexa([(-0.001, 0.08, 1.9), (0.86, 0.08, 1.82), (0.86, 0.08, 2.02), (-0.001, 0.08, c['front'])], [(-0.001, 0.1, 1.9), (0.86, 0.1, 1.82), (0.86, 0.1, 2.02), (-0.001, 0.1, c['front'])], 'trim', skip='rkl')
    b.pocket('deck', chamfer(rect(-0.42, 0.42, 1.2, 1.5), 0.05), 0.07, 'grille', inward=(0, -1, 0.3))
    # Louvres over the front wheels.
    b.repaint('deck', rect(0.6, 0.78, 1.22, 1.42), 'grille', picture=True)
    # Tail: open grille, slim lamps, diffuser.
    b.pocket('shell', rect(s.t(0.62), s.t(0.0) + 1, 0.57, 0.72), 0.06, 'grille')
    b.repaint('shell', rect(s.t(1.0) - 0.02, s.t(0.66), 0.63, 0.715), 'tail', picture=True)
    b.repaint('shell', rect(s.t(0.9), s.t(0.68), 0.575, 0.615), 'amber', picture=True)
    b.pocket('shell', rect(s.t(0.88), s.t(0.0) + 1, 0.315, 0.43), 0.12, 'under')
    for x in (0.4,):
        b.box((x, 0.12, c['rear'] + 0.03), (x + 0.012, 0.36, c['rear'] + 0.42), 'trim', skip='bf')
    k.plate(b, c['rear'] - 0.004, 0.5, False, w=0.2, h=0.045)
    door(b, s, 0.62, -0.5, 0.2, slant=0.08)
    a = s.z(0.05)
    b.repaint('shell', ngon(a, 0.45, 0.19, 8), 'number', picture=True)
    b.box((c['width'] / 2 - 0.16, 0.085, -0.82), (c['width'] / 2 - 0.045, 0.16, 0.82), 'trim', taper=0.02, skip='brfk')
    b.tube((c['width'] / 2 - 0.03, 0.205, -0.68), 0.05, 0.12, 'chrome', axis=0)
    b.pocket('shell', [(s.z(-0.6), 0.52), (s.z(-0.84), 0.5), (s.z(-0.84), 0.7), (s.z(-0.7), 0.7)], 0.06, 'grille', inward=(-0.8, 0, -0.4), shrink=0.05)
    k.deck_line(b, 0.88, 0.66)
    k.wing(b, c['rear'] + 0.02, -1.93, 1.063, 0.86, t=0.026, mat='stripe', rise=0.02, plates=(0.016, 0.17), post=(0.42, 0.018, 0.84, -2.2, -1.98, 'trim'))
    end(b, c)


CARS = {f.__name__: f for f in (nori, piko, tarn, vela, fjell, corvo, ostra, rook)}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    models, blends = args[0], args[1]
    preview = args[2] if len(args) > 2 and args[2] != '-' else None
    for name in args[3:] or CARS:
        k.fresh()
        CARS[name]()
        k.finish(name, models, blends, preview)
