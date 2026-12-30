"""Builds the three cars. Run through tools/blender/build.sh.

    blender -b --factory-startup --python-exit-code 1 --python cars.py -- <models dir> <blend dir> [preview dir] [car]

Dimensions must agree with src/data/cars/<id>.json (wheelbase, track, wheel radius, body box).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import carkit as k  # noqa: E402


def wheels(c):
    for name, left in (('wheel_FL', True), ('wheel_FR', False), ('wheel_RL', True), ('wheel_RR', False)):
        k.wheel(name, c, left)


def piko():
    """Front-wheel-drive hatchback: short nose, tall cabin, upright tail."""
    c = dict(
        front=1.95, rear=-1.91, width=1.66, wheelbase=2.42, radius=0.288, tire_width=0.185,
        track_f=1.43, track_r=1.42, rim_ratio=0.68, spokes=8, spoke_out=0.13, spoke_in=0.3, dish=0.03,
        front_sweep=0.26, rear_sweep=0.16, flare=0.018,
        stations=[1.72, 0.75, 0.35, 0.0, -0.35, -0.72, -1.7],
        sill=[(-1.91, 0.36), (-1.5, 0.2), (1.5, 0.2), (1.95, 0.24)],
        belt=[(-1.91, 0.9), (-1.7, 0.94), (0.0, 0.91), (0.95, 0.885), (1.3, 0.815), (1.54, 0.735), (1.95, 0.7)],
        plan=[(-1.91, 0.93), (-1.3, 0.985), (-0.5, 1.0), (0.8, 1.0), (1.4, 0.98), (1.95, 0.9)],
        crown=[(-1.91, 0.02), (0.9, 0.045), (1.6, 0.045), (1.95, 0.0)],
        rows=[dict(inset=0.03, y=0.2, mat='trim'), dict(inset=0.0, y=0.33), dict(inset=0.002, y=0.55), dict(inset=0.018, y=0.72), dict(inset=0.075, y=0.9)],
        nose=[dict(y=0.22, back=0.05), dict(y=0.33, back=0.0), dict(y=0.5, back=0.0), dict(y=0.62, back=0.05), dict(y=0.72, back=0.13)],
        tail=[dict(y=0.35, back=0.05), dict(y=0.42, back=0.0), dict(y=0.54, back=0.0), dict(y=0.74, back=0.05), dict(y=0.93, back=0.12)],
        cabin=dict(cowl=1.0, screen_bow=0.1, roof_front=0.32, roof_mid=-0.3, roof_rear=-1.36, tail=-1.76, base_half=0.755, roof_half=0.585,
                   roof_y=1.4, roof_rear_y=1.355, c_pillar=0.2, a_pillar=0.1, quarter=None, hatch=True, rear_base=0.94, rear_narrow=0.95),
    )
    s = k.Shell(c)
    b = k.Builder()
    s.add(b)
    k.cabin(b, c, s)
    # Face: big round-cornered lamps, thin grille, wide lower intake.
    s.patch(b, s.u_nose(0.56), s.u_nose(1.0) + 0.55, 0.555, 0.665, 'lamp', y0b=0.6, y1b=0.71)
    s.patch(b, s.u_nose(0.97), s.u_nose(1.0) + 0.62, 0.5, 0.545, 'amber', y0b=0.545, y1b=0.59)
    s.patch(b, 0, s.u_nose(0.46), 0.575, 0.64, 'trim')
    s.patch(b, 0, s.u_nose(0.62), 0.27, 0.39, 'trim')
    s.patch(b, s.u_nose(0.74), s.u_nose(0.95), 0.29, 0.37, 'lamp')
    # Tail: tall lamps beside the hatch.
    s.patch(b, s.u_tail(1.0) - 0.35, s.u_tail(0.74), 0.6, 0.86, 'tail', y0b=0.6, y1b=0.86)
    s.patch(b, s.u_tail(1.0) - 0.3, s.u_tail(0.74), 0.66, 0.71, 'amber', lift=0.007)
    s.patch(b, s.u_tail(0.62), s.u_tail(0.0), 0.535, 0.545, 'trim', lift=0.003)
    s.patch(b, s.u_tail(0.8), s.u_tail(0.0), 0.36, 0.42, 'trim')
    k.plate(b, 1.95, 0.45, True)
    k.plate(b, -1.885, 0.66, False)
    # Side: one long door, rubbing strip, spoiler on the roof edge.
    k.shut_lines(b, s, [0.72, -0.5], 0.26)
    k.handles(b, s, [-0.27], 0.75)
    s.patch(b, s.u_side(0.8), s.u_side(-0.8), 0.45, 0.49, 'trim', lift=0.01)
    b.box((-0.53, 1.335, -1.56), (0.53, 1.375, -1.34), 'paint', taper=0.02)
    b.box((0.38, 0.29, -1.9), (0.45, 0.345, -1.7), 'chrome')
    b.build('body')
    wheels(c)


def vela():
    """Rear-wheel-drive coupe: long nose, cabin set back, short deck."""
    c = dict(
        front=2.22, rear=-2.22, width=1.74, wheelbase=2.53, radius=0.312, tire_width=0.225,
        track_f=1.48, track_r=1.49, rim_ratio=0.73, spokes=5, spoke_out=0.14, spoke_in=0.42, dish=0.045,
        front_sweep=0.42, rear_sweep=0.24, flare=0.03,
        stations=[1.95, 0.72, 0.4, 0.0, -0.4, -0.72, -1.95],
        sill=[(-2.22, 0.36), (-1.75, 0.19), (1.7, 0.18), (2.22, 0.2)],
        belt=[(-2.22, 0.86), (-1.98, 0.905), (-1.27, 0.9), (0.0, 0.84), (0.75, 0.825), (1.27, 0.772), (1.48, 0.69), (1.62, 0.615), (2.22, 0.56)],
        plan=[(-2.22, 0.9), (-1.7, 0.975), (-1.2, 1.0), (-0.2, 0.975), (0.6, 0.975), (1.27, 0.995), (1.8, 0.93), (2.22, 0.82)],
        crown=[(-2.22, 0.015), (-1.2, 0.03), (0.75, 0.05), (1.5, 0.055), (2.0, 0.03), (2.22, 0.0)],
        rows=[dict(inset=0.035, y=0.18, mat='paint'), dict(inset=0.0, y=0.32), dict(inset=0.012, y=0.5), dict(inset=0.03, y=0.68), dict(inset=0.115, y=0.86)],
        nose=[dict(y=0.17, back=0.08), dict(y=0.28, back=0.01), dict(y=0.4, back=0.0), dict(y=0.49, back=0.05), dict(y=0.585, back=0.17)],
        tail=[dict(y=0.35, back=0.07), dict(y=0.42, back=0.0), dict(y=0.55, back=0.0), dict(y=0.74, back=0.03), dict(y=0.885, back=0.08)],
        cabin=dict(cowl=0.72, screen_bow=0.13, roof_front=-0.02, roof_mid=-0.32, roof_rear=-0.86, tail=-1.62, base_half=0.74, roof_half=0.53,
                   roof_y=1.27, roof_rear_y=1.235, c_pillar=0.26, a_pillar=0.1, quarter=None, rear_base=0.8, rear_narrow=0.9, black_frame=True),
    )
    s = k.Shell(c)
    b = k.Builder()
    s.add(b)
    k.cabin(b, c, s)
    # Face: slim swept lamps, one wide mouth.
    s.patch(b, s.u_nose(0.6), s.u_nose(1.0) + 0.75, 0.435, 0.5, 'lamp', y0b=0.53, y1b=0.59, lift=0.01)
    s.patch(b, 0, s.u_nose(0.66), 0.215, 0.35, 'trim')
    s.patch(b, s.u_nose(0.76), s.u_nose(0.96), 0.24, 0.33, 'trim')
    s.patch(b, s.u_nose(0.8), s.u_nose(0.93), 0.262, 0.31, 'amber', lift=0.008)
    # Tail: full-width dark band with lamps in it.
    s.patch(b, s.u_tail(1.0) - 0.3, s.u_tail(0.0), 0.63, 0.77, 'trim')
    s.patch(b, s.u_tail(1.0) - 0.22, s.u_tail(0.7), 0.645, 0.755, 'tail', lift=0.008)
    s.patch(b, s.u_tail(0.66), s.u_tail(0.5), 0.645, 0.755, 'tail', lift=0.008)
    s.patch(b, s.u_tail(0.47), s.u_tail(0.4), 0.655, 0.745, 'lamp', lift=0.008)
    s.patch(b, s.u_tail(0.78), s.u_tail(0.0), 0.355, 0.43, 'trim')
    k.plate(b, 2.215, 0.4, True)
    k.plate(b, -2.215, 0.5, False)
    k.shut_lines(b, s, [0.62, -0.62], 0.24)
    k.handles(b, s, [-0.38], 0.71)
    # Side vent behind the front wheel, lip spoiler, twin pipes, hood vents.
    s.patch(b, s.u_side(0.84), s.u_side(0.7), 0.5, 0.6, 'trim', y0b=0.53, y1b=0.6)
    b.box((-0.7, 0.9, -2.17), (0.7, 0.955, -1.99), 'paint', taper=0.025)
    for x in (0.42, 0.53):
        b.box((x, 0.29, -2.17), (x + 0.075, 0.355, -1.95), 'chrome', mirror=True)
    for z in (1.08, 1.2):
        y = s.deck_y(z, 0.32) + 0.004
        y2 = s.deck_y(z - 0.05, 0.32) + 0.004
        b.both([(0.2, y, z), (0.44, y - 0.008, z), (0.44, y2 - 0.008, z - 0.05), (0.2, y2, z - 0.05)], 'trim')
    b.build('body')
    wheels(c)


def fjell():
    """All-wheel-drive sedan: boxy, tall, scooped hood and a proper wing."""
    c = dict(
        front=2.23, rear=-2.19, width=1.74, wheelbase=2.57, radius=0.315, tire_width=0.225,
        track_f=1.49, track_r=1.49, rim_ratio=0.72, spokes=7, spoke_out=0.1, spoke_in=0.26, dish=0.02,
        front_sweep=0.24, rear_sweep=0.16, flare=0.032,
        stations=[2.02, 0.85, 0.5, 0.1, -0.12, -0.45, -0.85, -1.98],
        sill=[(-2.19, 0.37), (-1.75, 0.2), (1.75, 0.2), (2.23, 0.22)],
        belt=[(-2.19, 0.95), (-1.98, 0.975), (-1.3, 0.97), (0.0, 0.93), (0.9, 0.905), (1.6, 0.845), (2.0, 0.775), (2.23, 0.72)],
        plan=[(-2.19, 0.94), (-1.6, 0.985), (-0.5, 1.0), (0.9, 1.0), (1.6, 0.985), (2.23, 0.92)],
        crown=[(-2.19, 0.01), (-1.3, 0.02), (0.9, 0.04), (1.8, 0.035), (2.23, 0.0)],
        rows=[dict(inset=0.025, y=0.2, mat='trim'), dict(inset=0.0, y=0.34), dict(inset=0.0, y=0.56), dict(inset=0.015, y=0.76), dict(inset=0.085, y=0.93)],
        nose=[dict(y=0.2, back=0.05), dict(y=0.33, back=0.0), dict(y=0.52, back=0.0), dict(y=0.64, back=0.04), dict(y=0.735, back=0.1)],
        tail=[dict(y=0.36, back=0.05), dict(y=0.44, back=0.0), dict(y=0.58, back=0.0), dict(y=0.8, back=0.03), dict(y=0.965, back=0.07)],
        cabin=dict(cowl=0.88, screen_bow=0.11, roof_front=0.2, roof_mid=-0.2, roof_rear=-0.92, tail=-1.42, base_half=0.755, roof_half=0.575,
                   roof_y=1.42, roof_rear_y=1.385, c_pillar=0.12, a_pillar=0.1, quarter=0.7, rear_base=0.9, rear_narrow=0.94),
    )
    s = k.Shell(c)
    b = k.Builder()
    s.add(b)
    k.cabin(b, c, s)
    # Face: square twin lamps, deep intake with an intercooler, fog lamps.
    s.patch(b, s.u_nose(0.55), s.u_nose(1.0) + 0.4, 0.565, 0.68, 'lamp', y0b=0.6, y1b=0.7)
    s.patch(b, s.u_nose(1.0) + 0.42, s.u_nose(1.0) + 0.72, 0.6, 0.7, 'amber')
    s.patch(b, 0, s.u_nose(0.5), 0.57, 0.67, 'trim')
    s.patch(b, 0, s.u_nose(0.5), 0.61, 0.63, 'chrome', lift=0.01)
    s.patch(b, 0, s.u_nose(0.58), 0.25, 0.43, 'trim')
    s.patch(b, 0, s.u_nose(0.44), 0.28, 0.39, 'disc', lift=0.008)
    s.patch(b, s.u_nose(0.68), s.u_nose(0.92), 0.27, 0.4, 'trim')
    s.patch(b, s.u_nose(0.73), s.u_nose(0.87), 0.295, 0.375, 'lamp', lift=0.009)
    # Tail
    s.patch(b, s.u_tail(1.0) - 0.4, s.u_tail(0.58), 0.68, 0.84, 'tail')
    s.patch(b, s.u_tail(0.84), s.u_tail(0.66), 0.7, 0.76, 'lamp', lift=0.008)
    s.patch(b, s.u_tail(1.0) - 0.34, s.u_tail(0.86), 0.7, 0.76, 'amber', lift=0.008)
    s.patch(b, s.u_tail(0.75), s.u_tail(0.0), 0.365, 0.44, 'trim')
    k.plate(b, 2.235, 0.48, True)
    k.plate(b, -2.175, 0.72, False)
    k.shut_lines(b, s, [0.78, -0.16, -0.95], 0.26)
    k.handles(b, s, [0.05, -0.66], 0.79)
    # Hood scoop, wing on two posts, big pipe.
    y0, y1 = s.deck_y(1.45, 0), s.deck_y(0.98, 0)
    top0, top1 = y0 + 0.075, y1 + 0.035
    b.both([(0, top0, 1.42), (0.23, top0, 1.42), (0.27, top1, 0.98), (0, top1, 0.98)], 'paint')
    b.both([(0.23, top0, 1.42), (0.27, y0 - 0.02, 1.42), (0.3, y1 - 0.02, 0.98), (0.27, top1, 0.98)], 'paint')
    b.both([(0, y0 - 0.02, 1.42), (0.27, y0 - 0.02, 1.42), (0.23, top0, 1.42), (0, top0, 1.42)], 'trim')
    b.box((0.55, 0.95, -2.06), (0.595, 1.15, -1.93), 'paint', taper=0.005, mirror=True)
    b.box((-0.71, 1.14, -2.14), (0.71, 1.17, -1.9), 'paint', taper=0.02)
    b.box((0.71, 1.1, -2.16), (0.73, 1.195, -1.89), 'paint', taper=0.003, mirror=True)
    b.box((0.42, 0.28, -2.17), (0.53, 0.37, -1.95), 'chrome')
    b.build('body')
    wheels(c)


CARS = {'piko': piko, 'vela': vela, 'fjell': fjell}

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    models, blends = args[0], args[1]
    preview = args[2] if len(args) > 2 and args[2] != '-' else None
    for name in args[3:] or CARS:
        k.fresh()
        CARS[name]()
        k.finish(name, models, blends, preview)
