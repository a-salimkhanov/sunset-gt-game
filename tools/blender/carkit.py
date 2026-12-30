"""Low-poly car builder shared by all car scripts.

Coordinates in here follow the game: x left, y up, z forward, metres, origin on
the ground under the middle of the wheelbase. `to_bl` converts to Blender axes;
the glTF exporter converts back.

The body is a "ring" shell: a list of plan points runs from the nose centre round
one side to the tail centre, and every plan point carries the same rows of
heights. Hood, roof and glass are separate grids on top. Lights, grilles and
shut lines are patches that hug the shell a few millimetres above it.
"""
import math

import bmesh
import bpy

MATERIALS = {
    # name: (rgb, metallic, roughness, emission strength)
    'paint': ((0.8, 0.1, 0.05), 0.3, 0.35, 0),
    'paint_dark': ((0.03, 0.03, 0.035), 0.0, 0.55, 0),
    'glass': ((0.02, 0.025, 0.03), 0.0, 0.08, 0),
    'trim': ((0.025, 0.025, 0.028), 0.0, 0.7, 0),
    'under': ((0.008, 0.008, 0.01), 0.0, 0.95, 0),
    'lamp': ((0.85, 0.87, 0.9), 0.1, 0.15, 0),
    'tail': ((0.55, 0.01, 0.01), 0.0, 0.25, 0),
    'amber': ((0.9, 0.32, 0.02), 0.0, 0.3, 0),
    'chrome': ((0.7, 0.7, 0.72), 1.0, 0.2, 0),
    'plate': ((0.75, 0.75, 0.7), 0.0, 0.6, 0),
    'rim': ((0.62, 0.63, 0.66), 0.8, 0.35, 0),
    'tire': ((0.018, 0.018, 0.02), 0.0, 0.9, 0),
    'disc': ((0.25, 0.25, 0.27), 0.9, 0.4, 0),
}


def to_bl(p):
    return (p[0], -p[2], p[1])


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    rgb, metal, rough, _ = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    m.diffuse_color = (*rgb, 1)
    return m


class Builder:
    """Collects polygons with materials into one mesh object."""

    def __init__(self):
        self.verts, self.faces, self.mats, self.names = [], [], [], []
        # Function point -> point inside the body: faces turn away from it, whatever
        # their winding. The game culls back faces, Blender does not, so this matters.
        self.inside = None

    def poly(self, pts, mat, flip=False):
        if flip:
            pts = list(reversed(pts))
        if self.inside:
            n = [0.0, 0.0, 0.0]
            for a, b in zip(pts, pts[1:] + pts[:1]):  # Newell's method copes with bent quads
                n[0] += (a[1] - b[1]) * (a[2] + b[2])
                n[1] += (a[2] - b[2]) * (a[0] + b[0])
                n[2] += (a[0] - b[0]) * (a[1] + b[1])
            mid = [sum(p[k] for p in pts) / len(pts) for k in range(3)]
            ref = self.inside(mid)
            if sum(n[k] * (mid[k] - ref[k]) for k in range(3)) < 0:
                pts = list(reversed(pts))
        base = len(self.verts)
        self.verts += [to_bl(p) for p in pts]
        self.faces.append(tuple(range(base, base + len(pts))))
        if mat not in self.names:
            self.names.append(mat)
        self.mats.append(self.names.index(mat))

    def both(self, pts, mat, flip=False):
        """The polygon and its mirror image on the other side."""
        self.poly(pts, mat, flip)
        self.poly([(-x, y, z) for x, y, z in pts], mat, not flip)

    def grid(self, rows, mat, flip=False, mirror=False):
        put = self.both if mirror else self.poly
        for a, b in zip(rows, rows[1:]):
            for k in range(len(a) - 1):
                put([a[k], a[k + 1], b[k + 1], b[k]], mat, flip)

    def box(self, lo, hi, mat, taper=0.0, mirror=False):
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        t = taper
        b = [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)]
        u = [(x0 + t, y1, z0 + t), (x1 - t, y1, z0 + t), (x1 - t, y1, z1 - t), (x0 + t, y1, z1 - t)]
        keep, cx = self.inside, (x0 + x1) / 2
        self.inside = lambda m: (math.copysign(cx, m[0]) if mirror else cx, (y0 + y1) / 2, (z0 + z1) / 2)
        put = self.both if mirror else self.poly
        put(b, mat)
        put(u, mat)
        for i in range(4):
            j = (i + 1) % 4
            put([b[j], b[i], u[i], u[j]], mat)
        self.inside = keep

    def build(self, name, smooth_deg=32, origin=(0, 0, 0)):
        o = to_bl(origin)
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v[i] - o[i] for i in range(3)) for v in self.verts], [], self.faces)
        for n in self.names:
            me.materials.append(material(n))
        for p, m in zip(me.polygons, self.mats):
            p.material_index = m
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.0004)
        bm.to_mesh(me)
        bm.free()
        me.validate()
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        ob.location = o
        bpy.context.view_layer.objects.active = ob
        ob.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(smooth_deg))
        ob.select_set(False)
        return ob


def lerp(a, b, t):
    return a + (b - a) * t


def curve(points, x):
    """Piecewise linear lookup in [(x, y), ...] sorted by x."""
    if x <= points[0][0]:
        return points[0][1]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x <= x1:
            return lerp(y0, y1, (x - x0) / (x1 - x0))
    return points[-1][1]


def body_inside(m):
    """A point on the spine of the car for outward-facing panels."""
    return (0, 0.55, max(-1.2, min(1.2, m[2] * 0.8)))


class Shell:
    """The painted lower body. See the module docstring for the layout."""

    COLS = (0.0, 0.4, 0.75, 1.0)

    def __init__(self, c):
        self.c = c
        zf, zr = c['front'], c['rear']
        hw = c['width'] / 2
        r = c['radius']
        arch = r + c.get('arch_gap', 0.045)
        # The corners sit behind the most set-back row, so the side never folds over the nose.
        z0 = zf - c['front_sweep'] - max(q['back'] for q in c['nose'])
        z1 = zr + c['rear_sweep'] + max(q['back'] for q in c['tail'])
        zs = set()
        for zc in (c['wheelbase'] / 2, -c['wheelbase'] / 2):
            for k in range(9):
                zs.add(round(zc + arch * math.cos(math.pi * k / 8), 4))
        zs |= set(c['stations'])
        self.side_z = [z0] + sorted((z for z in zs if z1 + 0.02 < z < z0 - 0.02), reverse=True) + [z1]

        def bottom(z):
            y = curve(c['sill'], z)
            for zc in (c['wheelbase'] / 2, -c['wheelbase'] / 2):
                d = abs(z - zc)
                if d <= arch + 1e-4:
                    y = max(y, r + math.sqrt(max(0, arch * arch - d * d)))
            return y

        def flare(z):
            best = 0
            for zc in (c['wheelbase'] / 2, -c['wheelbase'] / 2):
                best = max(best, 1 - abs(z - zc) / (arch * 1.45))
            return max(0, best) * c.get('flare', 0.02)

        n = len(c['rows'])
        self.ring = []
        # Nose, then the side, then the tail.
        for t in self.COLS[:-1]:
            self.ring.append([self.end(t, j, True) for j in range(n)])
        first = len(self.ring)
        for i, z in enumerate(self.side_z):
            col = []
            y0, belt = bottom(z), curve(c['belt'], z)
            for j, row in enumerate(c['rows']):
                y = belt if j == n - 1 else max(y0 if j == 0 else row['y'], y0 + 0.02 * j)
                y = min(y, belt - 0.02 * (n - 1 - j))
                x = hw * curve(c['plan'], z) - row['inset'] + flare(z) * (1 - j / (n - 1))
                zz = z
                if i == 0:
                    x, y, zz = self.end(1.0, j, True)
                elif i == len(self.side_z) - 1:
                    x, y, zz = self.end(1.0, j, False)
                col.append((x, y, zz))
            self.ring.append(col)
        self.first, self.last = first, len(self.ring) - 1
        for t in reversed(self.COLS[:-1]):
            self.ring.append([self.end(t, j, False) for j in range(n)])

    def end(self, t, j, front):
        """Point of the nose or tail: t runs from the centre (0) to the corner (1)."""
        c = self.c
        row = (c['nose'] if front else c['tail'])[j]
        z = c['front'] - row['back'] if front else c['rear'] + row['back']
        sweep = c['front_sweep'] if front else c['rear_sweep']
        corner = self.side_z[0] if front else self.side_z[-1]
        hw = c['width'] / 2 * curve(c['plan'], corner) - c['rows'][j]['inset']
        s = sweep * t ** 2.4
        # The corner must be behind the rest of the row even where the row leans back.
        z = z - s if front else z + s
        return (hw * t, row['y'], z)

    # -- surface lookup -------------------------------------------------------

    def at(self, u, v):
        u = max(0, min(len(self.ring) - 1.0001, u))
        v = max(0, min(len(self.ring[0]) - 1.0001, v))
        i, j = int(u), int(v)
        a, b = u - i, v - j
        p = [lerp(lerp(self.ring[i][j][k], self.ring[i + 1][j][k], a), lerp(self.ring[i][j + 1][k], self.ring[i + 1][j + 1][k], a), b) for k in range(3)]
        return tuple(p)

    def normal(self, u, v):
        e = 0.05
        u = min(max(u, e), len(self.ring) - 1 - e)
        a, b = self.at(u - e, v), self.at(u + e, v)
        c, d = self.at(u, max(0, v - e)), self.at(u, v + e)
        s = [b[k] - a[k] for k in range(3)]
        t = [d[k] - c[k] for k in range(3)]
        n = (t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0])
        ln = math.sqrt(sum(q * q for q in n)) or 1
        n = tuple(q / ln for q in n)
        # Outwards: away from the middle of the car.
        p = self.at(u, v)
        if n[0] * p[0] + n[2] * p[2] * 0.4 < 0:
            n = tuple(-q for q in n)
        return n

    def u_nose(self, t):
        for i, (a, b) in enumerate(zip(self.COLS, self.COLS[1:])):
            if t <= b:
                return i + (t - a) / (b - a)
        return len(self.COLS) - 1

    def u_tail(self, t):
        return len(self.ring) - 1 - self.u_nose(t)

    def u_side(self, z):
        zs = [self.ring[i][-1][2] for i in range(self.first, self.last + 1)]
        for i, (a, b) in enumerate(zip(zs, zs[1:])):
            if z >= b:
                return self.first + i + max(0, (a - z) / (a - b))
        return self.last

    def v_of(self, u, y):
        n = len(self.ring[0])
        ys = [self.at(u, j)[1] for j in range(n - 1)] + [self.at(u, n - 1)[1]]
        for j in range(n - 1):
            if y <= ys[j + 1]:
                return j + max(0, (y - ys[j]) / max(1e-6, ys[j + 1] - ys[j]))
        return n - 1

    def patch(self, b, u0, u1, y0, y1, mat, lift=0.004, y0b=None, y1b=None, mirror=True):
        """Quad strip between two heights over the ring from u0 to u1; *b values apply at u1."""
        y0b = y0 if y0b is None else y0b
        y1b = y1 if y1b is None else y1b
        us = [u0] + [float(k) for k in range(math.ceil(u0 + 1e-6), math.floor(u1 - 1e-6) + 1)] + [u1]
        # Height grows with distance, not with ring index, so slanted edges stay straight.
        pos = [self.at(u, 2) for u in us]
        run = [0.0]
        for p, q in zip(pos, pos[1:]):
            run.append(run[-1] + math.dist(p, q))
        cols = []
        for u, d in zip(us, run):
            t = d / run[-1]
            lo, hi = lerp(y0, y0b, t), lerp(y1, y1b, t)
            va, vb = self.v_of(u, lo), self.v_of(u, hi)
            # Follow every row of the shell; rows outside the patch collapse and are removed later.
            vs = [va] + [min(max(float(k), va), vb) for k in range(len(self.ring[0]))] + [vb]
            col = []
            for v in vs:
                p, n = self.at(u, v), self.normal(u, v)
                col.append(tuple(p[q] + n[q] * lift for q in range(3)))
            cols.append(col)
        b.grid(cols, mat, flip=False, mirror=mirror)

    # -- panels ---------------------------------------------------------------

    def add(self, b):
        c = self.c
        b.inside = body_inside
        # `rows` with their own material (bumpers, sills) recolour the band above them.
        for i in range(len(self.ring) - 1):
            for j in range(len(self.ring[0]) - 1):
                mat = c['rows'][j].get('mat', 'paint')
                b.both([self.ring[i][j], self.ring[i + 1][j], self.ring[i + 1][j + 1], self.ring[i][j + 1]], mat, flip=True)
        # Hood, cowl and deck.
        rows = []
        top = len(self.ring[0]) - 1
        for i in range(self.first, self.last + 1):
            x, y, z = self.ring[i][top]
            crown = curve(c['crown'], z)
            row = []
            for t in self.COLS:
                zz = z
                if i == self.first:
                    zz = self.end(t, top, True)[2]
                elif i == self.last:
                    zz = self.end(t, top, False)[2]
                row.append((x * t, y + crown * (1 - t ** 2.2), zz))
            rows.append(row)
        # The nose edge has to meet the fascia, which has no crown.
        rows[0] = [self.end(t, top, True) for t in self.COLS]
        rows[-1] = [self.end(t, top, False) for t in self.COLS]
        self.deck = rows
        b.grid(rows, 'paint', flip=True, mirror=True)
        # Floor and wheel wells face the road and the wheels.
        b.inside = lambda m: (0, 5, m[2])
        floor = [[(0, self.ring[i][0][1], self.ring[i][0][2]), self.ring[i][0]] for i in range(self.first, self.last + 1)]
        b.grid(floor, 'under', flip=False, mirror=True)
        front = self.ring[0][0]
        b.both([(0, front[1], front[2]), self.ring[self.first][0], (self.ring[self.first][0][0], front[1], self.ring[self.first][0][2])], 'under')
        b.inside = body_inside
        for zc in (c['wheelbase'] / 2, -c['wheelbase'] / 2):
            a = c['radius'] + 0.045
            x = c['width'] / 2 - 0.3
            top = [(x, c['radius'] + a * math.sin(math.pi * q / 8), zc + a * math.cos(math.pi * q / 8)) for q in range(9)]
            b.both([(x, 0.16, zc - a), (x, 0.16, zc + a)] + top, 'under', flip=False)

    def deck_y(self, z, x=0.0):
        c = self.c
        hw = c['width'] / 2 * curve(c['plan'], z)
        return curve(c['belt'], z) + curve(c['crown'], z) * (1 - min(1, abs(x) / hw) ** 2.2)


def inset_quad(q, l, r, bot, top, lift=0.004):
    """Shrinks quad (bl, br, tr, tl) by metres on each side and lifts it along its normal."""
    bl, br, tr, tl = q

    def mix(a, b, d):
        ln = math.dist(a, b) or 1
        t = min(0.49, d / ln)
        return tuple(lerp(a[k], b[k], t) for k in range(3))

    lb, lt = mix(bl, br, l), mix(tl, tr, l)
    rb, rt = mix(br, bl, r), mix(tr, tl, r)
    pts = [mix(lb, lt, bot), mix(rb, rt, bot), mix(rt, rb, top), mix(lt, lb, top)]
    e1 = [br[k] - bl[k] for k in range(3)]
    e2 = [tl[k] - bl[k] for k in range(3)]
    n = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
    ln = math.sqrt(sum(q * q for q in n)) or 1
    return [tuple(p[k] + n[k] / ln * lift for k in range(3)) for p in pts]


def cabin(b, c, shell):
    """Greenhouse: paint frame with glass panes set into it."""
    g = c['cabin']
    y = lambda z, x: shell.deck_y(z, x) - 0.012  # noqa: E731
    wb, wt = g['base_half'], g['roof_half']
    A = (wb * g.get('front_narrow', 0.94), y(g['cowl'], wb), g['cowl'])
    A0 = (0, y(g['cowl'] + g['screen_bow'], 0), g['cowl'] + g['screen_bow'])
    B = (wt * 0.95, g['roof_y'] - 0.03, g['roof_front'])
    B0 = (0, g['roof_y'] - 0.008, g['roof_front'] + g['screen_bow'] * 0.6)
    M = (wt, g['roof_y'] - 0.018, g['roof_mid'])
    M0 = (0, g['roof_y'], g['roof_mid'])
    C = (wt * g.get('rear_narrow', 0.94), g['roof_rear_y'] - 0.022, g['roof_rear'])
    C0 = (0, g['roof_rear_y'], g['roof_rear'] - 0.04)
    D = (wb * g.get('rear_base', 0.9), y(g['tail'], wb), g['tail'])
    D0 = (0, y(g['tail'] - 0.05, 0), g['tail'] - 0.05)
    P = (wb, y(g['roof_mid'], wb), g['roof_mid'])

    # Roof
    b.both([B0, B, M, M0], 'paint')
    b.both([M0, M, C, C0], 'paint')
    # Windscreen and rear window: frame, then pane.
    for quad, l, r, bot, top in (
        ([A0, A, B, B0], 0.0, 0.05, 0.02, 0.03),
        ([D, D0, C0, C], 0.055 if not g.get('hatch') else 0.06, 0.0, 0.03, 0.03),
    ):
        b.both(quad, 'paint_dark' if g.get('black_frame') else 'paint', flip=False)
        b.both(inset_quad(quad, l, r, bot, top), 'glass')
    # Sides, split at the B pillar.
    b.both([A, P, M, B], 'paint')
    b.both([P, D, C, M], 'paint')
    b.both(inset_quad([A, P, M, B], g.get('a_pillar', 0.09), 0.025, 0.02, 0.035), 'glass')
    rear = [P, D, C, M]
    q = g.get('quarter')
    if q:  # third side window behind the rear door
        E = tuple(lerp(P[k], D[k], q) for k in range(3))
        F = tuple(lerp(M[k], C[k], q) for k in range(3))
        b.both(inset_quad([P, E, F, M], 0.025, 0.02, 0.02, 0.035), 'glass')
        b.both(inset_quad([E, D, C, F], 0.02, g['c_pillar'], 0.02, 0.035), 'glass')
    else:
        b.both(inset_quad(rear, 0.025, g['c_pillar'], 0.02, 0.035), 'glass')
    # Mirrors
    mz = g['cowl'] - 0.2
    mx, my = shell.ring[int(shell.u_side(mz))][-1][0], shell.deck_y(mz, 9) + 0.02
    b.box((mx - 0.05, my, mz - 0.05), (mx + 0.13, my + 0.11, mz + 0.06), g.get('mirror', 'paint'), taper=0.012, mirror=True)


def shut_lines(b, shell, zs, y0, y1=None):
    for z in zs:
        u = shell.u_side(z)
        top = (y1 or curve(shell.c['belt'], z)) - 0.012
        w = shell.u_side(z - 0.012)
        shell.patch(b, u, w, y0, top, 'trim', lift=0.004)


def handles(b, shell, zs, y):
    for z in zs:
        shell.patch(b, shell.u_side(z), shell.u_side(z - 0.17), y, y + 0.03, 'trim', lift=0.012)


def plate(b, z, y, front, w=0.26, h=0.055):
    d = 0.012 if front else -0.012
    del front
    b.poly([(w, y - h, z + d), (-w, y - h, z + d), (-w, y + h, z + d), (w, y + h, z + d)], 'plate')


def wheel(name, spec, left):
    """Wheel with its outer face towards +x (left) or -x; origin at the hub."""
    r, w = spec['radius'], spec['tire_width']
    seg, rim_r = 18, r * spec['rim_ratio']
    b = Builder()
    s = 1 if left else -1

    def ring(rad, x):
        return [(x * s, math.cos(2 * math.pi * k / seg) * rad, math.sin(2 * math.pi * k / seg) * rad) for k in range(seg + 1)]

    hw = w / 2
    outward = lambda m: (-s, 0, 0)  # noqa: E731
    b.inside = lambda m: (0, 0, 0)
    tread = [ring(rim_r, -hw), ring(r - 0.02, -hw), ring(r, -hw + 0.025), ring(r, hw - 0.025), ring(r - 0.02, hw), ring(rim_r, hw - 0.004)]
    b.grid(tread, 'tire')
    # Rim lip and barrel face outwards and towards the axle.
    b.inside = lambda m: (-s, m[1] * 2, m[2] * 2)
    b.grid([ring(rim_r, hw - 0.004), ring(rim_r * 0.92, hw - 0.012), ring(rim_r * 0.9, hw - 0.07)], 'rim')
    b.inside = lambda m: (s, 0, 0)
    b.grid([ring(rim_r, -hw + 0.01), ring(0.001, -hw + 0.01)], 'under')
    b.inside = outward
    b.grid([ring(rim_r * 0.9, hw - 0.075), ring(0.001, hw - 0.075)], 'under')
    b.grid([ring(rim_r * 0.72, hw - 0.066), ring(0.001, hw - 0.066)], 'disc')
    n = spec['spokes']
    face, dish = hw - 0.012, hw - spec['dish']
    R1, R0 = rim_r * 0.93, rim_r * 0.2
    aw, bw = spec['spoke_out'], spec['spoke_in']

    def at(rad, ang, x):
        return (x * s, math.cos(ang) * rad, math.sin(ang) * rad)

    for k in range(n):
        a = 2 * math.pi * (k + 0.5) / n
        o0, o1 = at(R1, a - aw, face), at(R1, a + aw, face)
        i0, i1 = at(R0, a - bw, dish), at(R0, a + bw, dish)
        b.inside = outward
        b.poly([i0, i1, o1, o0], 'rim')
        middle = at((R0 + R1) / 2, a, dish)
        b.inside = lambda m, middle=middle: (m[0], middle[1], middle[2])
        for p, q in ((i0, o0), (i1, o1)):
            b.poly([p, q, (q[0] - 0.03 * s, q[1], q[2]), (p[0] - 0.03 * s, p[1], p[2])], 'rim')
    b.inside = outward
    b.grid([ring(rim_r * 0.27, dish - 0.012), ring(rim_r * 0.2, dish + 0.006), ring(0.001, dish + 0.01)], 'rim')
    x = spec['track_' + ('f' if name[-2] == 'F' else 'r')] / 2 * s
    z = spec['wheelbase'] / 2 * (1 if name[-2] == 'F' else -1)
    ob = b.build(name, 40)
    ob.location = to_bl((x, r, z))
    return ob


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def finish(name, out_dir, blend_dir, preview=None):
    import os
    tris = 0
    for ob in bpy.data.objects:
        ob.data.calc_loop_triangles()
        tris += len(ob.data.loop_triangles)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(blend_dir, name + '.blend'), compress=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, name + '.glb'), export_format='GLB', export_yup=True, export_apply=True, export_animations=False, export_cameras=False, export_lights=False)
    print(f'CAR {name}: {tris} triangles, {os.path.getsize(os.path.join(out_dir, name + ".glb")) / 1024:.0f} kB')
    if preview:
        render(name, preview)


def render(name, out):
    """Quick Cycles contact sheet for eyeballing a model without the game."""
    import os
    from mathutils import Vector
    # Show back faces as holes, the way the game will.
    for m in bpy.data.materials:
        t = m.node_tree
        shader, output = t.nodes['Principled BSDF'], t.nodes['Material Output']
        mix, hole, geo = t.nodes.new('ShaderNodeMixShader'), t.nodes.new('ShaderNodeBsdfTransparent'), t.nodes.new('ShaderNodeNewGeometry')
        t.links.new(geo.outputs['Backfacing'], mix.inputs[0])
        t.links.new(shader.outputs[0], mix.inputs[1])
        t.links.new(hole.outputs[0], mix.inputs[2])
        t.links.new(mix.outputs[0], output.inputs[0])
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 12
    sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 800, 450
    sc.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.5, 0.58, 0.7, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3
    sun.rotation_euler = (0.7, 0.3, 0.5)
    sc.collection.objects.link(sun)
    me = bpy.data.meshes.new('ground')
    me.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
    me.materials.append(material('disc'))
    sc.collection.objects.link(bpy.data.objects.new('ground', me))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 50
    sc.collection.objects.link(cam)
    sc.camera = cam
    for tag, pos in (('front', (3.6, 1.5, 5.6)), ('rear', (3.4, 1.7, -5.8))):
        cam.location = Vector(to_bl(pos))
        d = Vector(to_bl((0, 0.6, 0))) - cam.location
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, f'{name}-{tag}.png')
        bpy.ops.render.render(write_still=True)
