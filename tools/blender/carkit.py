"""Low-poly car builder shared by all car scripts.

Coordinates in here follow the game: x left, y up, z forward, metres, origin on
the ground under the middle of the wheelbase. `to_bl` converts to Blender axes;
the glTF exporter converts back.

How a body comes together:

1. Only the left half (x >= 0) is modelled; `Builder.build` mirrors it. Things that
   exist once (driver, plates, wipers) are added with `single=True`.
2. The painted body is a "ring" shell (see `Shell`), the greenhouse a few grids on top.
   Both get smooth normals first.
3. Then openings are cut: every surface carries flat 2D coordinates (`par`), a region is
   a convex polygon in them, and `cut` takes the pieces inside it out. The pieces come
   back as glass, as another material, or as a pocket with a lamp or a grille at the
   bottom. Cut edges keep the normals of the uncut surface, so reflections run on.
"""
import math

import bpy

# Preview colours only: the game replaces every material by name (src/render/cars/materials.ts).
MATERIALS = {
    # name: (rgb, metallic, roughness)
    'paint': ((0.8, 0.1, 0.05), 0.3, 0.3),
    'paint_dark': ((0.02, 0.02, 0.024), 0.0, 0.3),
    'white': ((0.75, 0.74, 0.7), 0.0, 0.3),
    'stripe': ((0.65, 0.03, 0.03), 0.0, 0.35),
    'glass': ((0.03, 0.04, 0.05), 0.0, 0.05),
    'lens': ((0.8, 0.85, 0.9), 0.0, 0.05),
    'trim': ((0.02, 0.02, 0.022), 0.0, 0.7),
    'under': ((0.008, 0.008, 0.01), 0.0, 0.95),
    'interior': ((0.035, 0.033, 0.034), 0.0, 0.9),
    'seat': ((0.12, 0.08, 0.06), 0.0, 0.8),
    'suit': ((0.1, 0.12, 0.3), 0.0, 0.8),
    'helmet': ((0.8, 0.8, 0.78), 0.0, 0.25),
    'lamp': ((0.85, 0.87, 0.9), 0.6, 0.15),
    'lamp_round': ((0.85, 0.87, 0.9), 0.6, 0.15),
    'tail': ((0.55, 0.01, 0.01), 0.0, 0.25),
    'tail_round': ((0.55, 0.01, 0.01), 0.0, 0.25),
    'reverse': ((0.8, 0.8, 0.8), 0.0, 0.25),
    'amber': ((0.9, 0.32, 0.02), 0.0, 0.3),
    'chrome': ((0.7, 0.7, 0.72), 1.0, 0.2),
    'grille': ((0.05, 0.05, 0.055), 0.2, 0.6),
    'mesh': ((0.04, 0.04, 0.045), 0.2, 0.6),
    'plate': ((0.75, 0.75, 0.7), 0.0, 0.6),
    'flap': ((0.8, 0.1, 0.05), 0.3, 0.3),
    'badge': ((0.8, 0.1, 0.05), 0.3, 0.3),
    'number': ((0.85, 0.85, 0.85), 0.0, 0.4),
    'rim': ((0.62, 0.63, 0.66), 0.8, 0.35),
    'lip': ((0.66, 0.67, 0.7), 0.9, 0.25),
    'blur': ((0.4, 0.4, 0.42), 0.8, 0.35),
    'tire': ((0.018, 0.018, 0.02), 0.0, 0.9),
    'disc': ((0.35, 0.35, 0.37), 0.9, 0.4),
    'caliper': ((0.6, 0.04, 0.03), 0.0, 0.4),
}


READABLE = ('number', 'badge', 'plate')


def to_bl(p):
    return (p[0], -p[2], p[1])


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    rgb, metal, rough = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    m.diffuse_color = (*rgb, 1)
    return m


# ------------------------------------------------------------------- vectors


def lerp(a, b, t):
    return a + (b - a) * t


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def add(a, b, s=1.0):
    return tuple(x + y * s for x, y in zip(a, b))


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def unit(a):
    ln = math.sqrt(dot(a, a)) or 1
    return tuple(x / ln for x in a)


def newell(pts):
    """Unnormalised normal of a possibly bent polygon, twice its area long."""
    n = [0.0, 0.0, 0.0]
    for a, b in zip(pts, pts[1:] + pts[:1]):
        n[0] += (a[1] - b[1]) * (a[2] + b[2])
        n[1] += (a[2] - b[2]) * (a[0] + b[0])
        n[2] += (a[0] - b[0]) * (a[1] + b[1])
    return tuple(n)


def centre(pts):
    return tuple(sum(p[k] for p in pts) / len(pts) for k in range(3))


def curve(points, x):
    """Piecewise linear lookup in [(x, y), ...] sorted by x."""
    if x <= points[0][0]:
        return points[0][1]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x <= x1:
            return lerp(y0, y1, (x - x0) / (x1 - x0))
    return points[-1][1]


# ------------------------------------------------------------- 2D convex regions


def area2(q):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(q, q[1:] + q[:1])) / 2


def ccw(q):
    return list(q) if area2(q) > 0 else list(reversed(q))


def rect(a0, a1, b0, b1):
    return [(a0, b0), (a1, b0), (a1, b1), (a0, b1)]


def ngon(cx, cy, r, n=10, ry=None, turn=0.5):
    ry = ry or r
    return [(cx + math.cos(2 * math.pi * (k + turn) / n) * r, cy + math.sin(2 * math.pi * (k + turn) / n) * ry) for k in range(n)]


def inset(q, d):
    """Moves every edge inwards by d metres (a number, or one per edge; negative grows)."""
    n = len(q)
    d = list(d) if isinstance(d, (list, tuple)) else [d] * n
    s = 1 if area2(q) > 0 else -1
    lines = []
    for k in range(n):
        a, b = q[k], q[(k + 1) % n]
        ex, ey = b[0] - a[0], b[1] - a[1]
        ln = math.hypot(ex, ey) or 1
        nx, ny = -ey / ln * s, ex / ln * s
        lines.append((a[0] + nx * d[k], a[1] + ny * d[k], ex, ey))
    out = []
    for k in range(n):
        x1, y1, ax, ay = lines[k - 1]
        x2, y2, bx, by = lines[k]
        den = ax * by - ay * bx
        t = ((x2 - x1) * by - (y2 - y1) * bx) / den if abs(den) > 1e-9 else 1
        out.append((x1 + ax * t, y1 + ay * t))
    return out


def chamfer(q, r):
    """Cuts the corners off; r is one length or one per corner."""
    n = len(q)
    r = list(r) if isinstance(r, (list, tuple)) else [r] * n
    out = []
    for k in range(n):
        p, a, b = q[k], q[k - 1], q[(k + 1) % n]
        if r[k] <= 0:
            out.append(p)
            continue
        for o in (a, b):
            ln = math.dist(p, o)
            t = min(0.45, r[k] / ln)
            out.append((lerp(p[0], o[0], t), lerp(p[1], o[1], t)))
    return out


# ------------------------------------------------------------------- builder


class Poly:
    __slots__ = ('p', 'n', 'uv', 'q', 'mat', 'surf', 'grp', 'single', 'back')

    def __init__(self, p, mat, n=None, uv=None, q=None, surf=None, grp=None, single=False, back=False):
        self.p, self.mat, self.n, self.uv, self.q = p, mat, n, uv, q
        self.surf, self.grp, self.single, self.back = surf, grp, single, back

    def flip(self):
        for k in ('p', 'n', 'uv', 'q'):
            v = getattr(self, k)
            if v:
                setattr(self, k, list(reversed(v)))


class Builder:
    """Collects polygons of the left half of a car."""

    def __init__(self):
        self.polys = []
        # Function point -> point inside the body: faces turn away from it, whatever
        # their winding. The game culls back faces, Blender does not, so this matters.
        self.inside = None

    def poly(self, pts, mat, uv=None, q=None, surf=None, grp=None, single=False):
        f = Poly(list(pts), mat, uv=uv and list(uv), q=q and list(q), surf=surf, grp=grp, single=single)
        if self.inside:
            mid = centre(f.p)
            if dot(newell(f.p), add(mid, self.inside(mid), -1)) < 0:
                f.flip()
        self.polys.append(f)
        return f

    def grid(self, rows, mat, pars=None, bend=None, **kw):
        """Quads between rows. With `bend` a quad more twisted than that (m) becomes two triangles,
        so a copy of it seen from the other side folds along the same diagonal."""
        for i in range(len(rows) - 1):
            a, b = rows[i], rows[i + 1]
            for k in range(len(a) - 1):
                p = [a[k], a[k + 1], b[k + 1], b[k]]
                q = pars and [pars[i][k], pars[i][k + 1], pars[i + 1][k + 1], pars[i + 1][k]]
                if bend and abs(dot(unit(newell(p)), add(p[0], p[1], -1)) + dot(unit(newell(p)), add(p[2], p[3], -1))) / 2 > bend:
                    for t in ((0, 1, 2), (0, 2, 3)):
                        self.poly([p[j] for j in t], mat, q=q and [q[j] for j in t], **kw)
                else:
                    self.poly(p, mat, q=q, **kw)

    def box(self, lo, hi, mat, taper=0.0, skip='', top=None, single=False):
        """Box between two corners. `skip` drops faces by letter: b(ottom) t(op) l(eft) r(ight) f(ront) k(back)."""
        (x0, y0, z0), (x1, y1, z1) = lo, hi
        t = taper
        b = [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)]
        u = [(x0 + t, y1, z0 + t), (x1 - t, y1, z0 + t), (x1 - t, y1, z1 - t), (x0 + t, y1, z1 - t)]
        self.hexa(b, u, mat, skip, top, single)

    def hexa(self, b, u, mat, skip='', top=None, single=False):
        """Any six-sided block from a bottom and a top quad, both starting at the right rear corner."""
        keep = self.inside
        c = centre(b + u)
        self.inside = lambda m: c
        sides = {'k': (0, 1), 'l': (1, 2), 'f': (2, 3), 'r': (3, 0)}
        if 'b' not in skip:
            self.poly(b, mat, single=single)
        if 't' not in skip:
            self.poly(u, top or mat, single=single)
        for name, (i, j) in sides.items():
            if name not in skip:
                self.poly([b[j], b[i], u[i], u[j]], mat, single=single)
        self.inside = keep

    def tube(self, c, r, length, mat, n=7, axis=2, bore='under', single=False):
        """Short open pipe pointing backwards (axis z) or sideways (axis x)."""
        def ring(rad, d):
            out = []
            for k in range(n):
                a = 2 * math.pi * k / n
                s, t = math.cos(a) * rad, math.sin(a) * rad
                out.append((c[0] + s, c[1] + t, c[2] + d) if axis == 2 else (c[0] + d, c[1] + t, c[2] + s))
            return out
        d = length if axis == 2 else -length
        end, start = ring(r, 0), ring(r, d)
        keep = self.inside
        self.inside = lambda m: (m[0], c[1], c[2]) if axis == 0 else (c[0], c[1], m[2])
        for k in range(n):
            j = (k + 1) % n
            self.poly([end[k], end[j], start[j], start[k]], mat, grp=('tube', *c), single=single)
        self.inside = lambda m: add(c, (0, 0, 1) if axis == 2 else (-1, 0, 0))
        self.poly(ring(r * 0.99, 0), mat, single=single)
        self.poly([add(p, (0, 0, -0.003) if axis == 2 else (0.003, 0, 0)) for p in ring(r * 0.76, 0)], bore, single=single)
        self.inside = keep

    # -- normals ------------------------------------------------------------

    def smooth(self, grp, degrees):
        """Averages the normals of a group over edges flatter than `degrees`, across the centre line too."""
        lim = math.cos(math.radians(degrees))
        mine = [f for f in self.polys if f.grp == grp and f.n is None]
        faces = [(f, newell(f.p)) for f in mine]
        at = {}

        def key(p):
            return tuple(round(v * 2000) for v in p)
        for f, n in faces:
            un = unit(n)
            for i, p in enumerate(f.p):
                a, b = add(f.p[i - 1], p, -1), add(f.p[(i + 1) % len(f.p)], p, -1)
                ang = math.acos(max(-1, min(1, dot(unit(a), unit(b)))))
                at.setdefault(key(p), []).append((un, ang))
                if abs(p[0]) < 1e-4 and not f.single:
                    at[key(p)].append(((-un[0], un[1], un[2]), ang))
        for f, n in faces:
            un = unit(n)
            f.n = []
            for p in f.p:
                s = (0.0, 0.0, 0.0)
                for m, w in at[key(p)]:
                    if dot(m, un) >= lim:
                        s = add(s, m, w)
                f.n.append(unit(s))

    # -- openings -----------------------------------------------------------

    def cut(self, surf, region):
        """Removes what lies inside a convex region of a surface and returns the pieces."""
        region = ccw(region)
        edges = list(zip(region, region[1:] + region[:1]))
        lo = [min(p[k] for p in region) for k in (0, 1)]
        hi = [max(p[k] for p in region) for k in (0, 1)]
        keep, pieces = [], []
        for f in self.polys:
            if f.surf != surf or any(max(q[k] for q in f.q) <= lo[k] + 1e-6 or min(q[k] for q in f.q) >= hi[k] - 1e-6 for k in (0, 1)):
                keep.append(f)
                continue
            rest, outs = list(zip(f.p, f.n, f.q)), []
            for a, b in edges:
                rest, out = split(rest, a, b)
                if out:
                    outs.append(out)
                if not rest:
                    break
            if not rest or abs(area2([v[2] for v in rest])) < 1e-7:
                keep.append(f)
                continue
            for part, dest in [(o, keep) for o in outs] + [(rest, pieces)]:
                if len(part) > 2 and abs(area2([v[2] for v in part])) > 1e-8:
                    dest.append(Poly([v[0] for v in part], f.mat, n=[v[1] for v in part], q=[v[2] for v in part], surf=surf, grp=f.grp, single=f.single))
        self.polys = keep
        return pieces

    def fill(self, pieces, mat, region=None, lift=0.0, surf=None):
        """Puts cut pieces back in another material. With `region` its bounding box becomes the 0..1 picture area."""
        for f in pieces:
            pts = [add(p, n, lift) for p, n in zip(f.p, f.n)] if lift else f.p
            self.polys.append(Poly(list(pts), mat, n=list(f.n), q=list(f.q), uv=region and frame(f.q, region), surf=surf or f.surf, grp=f.grp, single=f.single))

    def repaint(self, surf, region, mat, picture=False):
        self.fill(self.cut(surf, region), mat, region if picture else None)

    def decal(self, surf, region, mat, lift=0.003, picture=False):
        """Copies a region of the surface and lays it on top."""
        keep = self.polys
        pieces = self.cut(surf, region)
        self.polys = keep
        self.fill(pieces, mat, region if picture else None, lift, surf='decal')

    def pocket(self, surf, region, depth, back, wall='trim', inward=None, shrink=0.12, lens=False, flat=False):
        """A recess: walls down to a picture (lamp, grille) at the bottom, optionally under clear glass."""
        region = ccw(region)
        pieces = self.cut(surf, region)
        if not pieces:
            raise ValueError(f'region {region} misses {surf}')
        ns = unit(tuple(sum(n[k] for f in pieces for n in f.n) for k in range(3)))
        d = unit(inward) if inward else tuple(-v for v in ns)
        pts = [p for f in pieces for p in f.p]
        mid = centre(pts)
        if min(p[0] for p in pts) < 1e-4:
            mid = (0.0, mid[1], mid[2])  # The other half is a mirror image: the middle is on the centre line.

        def sink(p):
            q = add(p, d, depth)
            if flat:  # The bottom becomes a plane, whatever the body does around it.
                q = add(q, d, -dot(add(p, mid, -1), d))
            c = add(mid, d, depth)
            return mix(q, add(c, d, dot(add(q, c, -1), d)), shrink)
        edges = list(zip(region, region[1:] + region[:1]))
        keep = self.inside
        for f in pieces:
            m = len(f.p)
            self.polys.append(Poly([sink(p) for p in f.p], back, uv=frame(f.q, region), surf='pocket', grp=('pocket', len(self.polys)), single=f.single))
            for i in range(m):
                j = (i + 1) % m
                if abs(f.p[i][0]) < 1e-4 and abs(f.p[j][0]) < 1e-4:
                    continue  # the centre line is not a border
                if any(side(f.q[i], a, b) and side(f.q[j], a, b) for a, b in edges):
                    self.inside = lambda w: add(w, add(w, mid, -1))
                    self.poly([f.p[i], f.p[j], sink(f.p[j]), sink(f.p[i])], wall, single=f.single)
        self.inside = keep
        if lens:
            self.fill(pieces, 'lens', surf='lens')

    # -- output -------------------------------------------------------------

    def triangles(self):
        return sum((len(f.p) - 2) * (1 if f.single else 2) for f in self.polys)

    def stats(self):
        n = {}
        for f in self.polys:
            k = f'{f.surf or f.grp if isinstance(f.surf or f.grp, str) else (f.surf or f.grp or ("",))[0]}/{f.mat}'
            n[k] = n.get(k, 0) + (len(f.p) - 2) * (1 if f.single else 2)
        return ' '.join(f'{k}={v}' for k, v in sorted(n.items(), key=lambda t: -t[1]))

    def bounds(self, keep=lambda p: True):
        pts = [p for f in self.polys for p in f.p if keep(p)]
        return [(min(p[k] for p in pts), max(p[k] for p in pts)) for k in range(3)]

    def build(self, name, origin=(0, 0, 0), mirror_all=False):
        """Makes the Blender object. `mirror_all` flips the whole thing: right-hand wheels."""
        for g in {f.grp for f in self.polys if f.n is None and f.grp is not None}:
            self.smooth(g, 40)
        verts, index, faces, mats, names, normals, uvs = [], {}, [], [], [], [], []

        def put(p, n, uv, mat, back):
            ids = []
            for v in p:
                k = (*(round(c * 4000) for c in v), back)
                if k not in index:
                    index[k] = len(verts)
                    verts.append(to_bl(add(v, origin, -1)))
                ids.append(index[k])
            use = [i for i in range(len(ids)) if ids[i] != ids[i - 1]]
            if len({ids[i] for i in use}) < 3:
                return
            faces.append([ids[i] for i in use])
            if mat not in names:
                names.append(mat)
            mats.append(names.index(mat))
            normals.extend(to_bl(n[i]) for i in use)
            uvs.extend(uv[i] for i in use)
        for f in self.polys:
            n = f.n or [unit(newell(f.p))] * len(f.p)
            uv = f.uv or [(0.5, 0.5)] * len(f.p)
            if not mirror_all:
                put(f.p, n, uv, f.mat, f.back)
            if mirror_all or not f.single:
                if f.mat in READABLE:  # writing must not turn into mirror writing
                    uv = [(1 - u, v) for u, v in uv]
                put([(-x, y, z) for x, y, z in reversed(f.p)], [(-x, y, z) for x, y, z in reversed(n)], list(reversed(uv)), f.mat, f.back)
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], faces)
        for n in names:
            me.materials.append(material(n))
        for p, m in zip(me.polygons, mats):
            p.material_index = m
        layer = me.uv_layers.new(name='uv')
        for loop, uv in zip(layer.data, uvs):
            loop.uv = uv
        me.normals_split_custom_set(normals)
        me.update()
        ob = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(ob)
        ob.location = to_bl(origin)
        return ob


def side(q, a, b):
    """Is q on the line through a and b?"""
    ex, ey = b[0] - a[0], b[1] - a[1]
    return abs(ex * (q[1] - a[1]) - ey * (q[0] - a[0])) / math.hypot(ex, ey) < 1e-5


def split(poly, a, b):
    """Splits [(p, n, q)] by the line a-b in q space: left part, right part (empty lists if none)."""
    ex, ey = b[0] - a[0], b[1] - a[1]
    ln = math.hypot(ex, ey)
    d = [(ex * (v[2][1] - a[1]) - ey * (v[2][0] - a[0])) / ln for v in poly]
    d = [0.0 if abs(x) < 1e-6 else x for x in d]
    if all(x >= 0 for x in d):
        return poly, []
    if all(x <= 0 for x in d):
        return [], poly
    left, right = [], []
    for i, v in enumerate(poly):
        j = (i + 1) % len(poly)
        if d[i] >= 0:
            left.append(v)
        if d[i] <= 0:
            right.append(v)
        if d[i] * d[j] < 0:
            t = d[i] / (d[i] - d[j])
            w = poly[j]
            c = (mix(v[0], w[0], t), unit(mix(v[1], w[1], t)), mix(v[2], w[2], t))
            left.append(c)
            right.append(c)
    return left, right


def frame(qs, region):
    lo = [min(p[k] for p in region) for k in (0, 1)]
    hi = [max(p[k] for p in region) for k in (0, 1)]
    return [tuple((q[k] - lo[k]) / (hi[k] - lo[k]) for k in (0, 1)) for q in qs]


def body_inside(m):
    """A point on the spine of the car for outward-facing panels."""
    return (0, 0.5, max(-1.2, min(1.2, m[2] * 0.8)))


# --------------------------------------------------------------------- shell


class Shell:
    """The painted lower body: a list of columns runs from the nose centre round the left side
    to the tail centre, every column carries the same rows of heights. Hood, cowl and boot lid
    are a grid on top (`deck`).

    Flat coordinates for cutting: on the shell (metres along the side from the nose centre, y),
    with `n(t)`, `z(z)` and `t(t)` as helpers for the first one; on the deck (x, z).
    """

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
        self.floor_z = {z for k, z in enumerate(sorted(zs)) if k % 9 % 2 == 0}
        zs |= set(c['stations'])
        zs = sorted((z for z in zs if z1 + 0.02 < z < z0 - 0.02), reverse=True)
        self.side_z = [z0] + zs + [z1]
        axles = (c['wheelbase'] / 2, -c['wheelbase'] / 2)

        def bottom(z):
            y = curve(c['sill'], z)
            for zc in axles:
                d = abs(z - zc)
                if d <= arch + 1e-4:
                    y = max(y, r + math.sqrt(max(0, arch * arch - d * d)))
            return y

        def flare(z):
            amount = c.get('flare', 0.02)
            amount = amount if isinstance(amount, tuple) else (amount, amount)
            reach = c.get('flare_reach', 1.45)
            return max(max(0, 1 - abs(z - zc) / (arch * reach)) * a for zc, a in zip(axles, amount))

        self.hw = hw
        for _ in range(3):  # Flares and insets decide where the widest point is; settle on the exact width.
            self.lay_ring(bottom, flare)
            self.hw *= hw / max(p[0] for col in self.ring for p in col)
        self.lay_ring(bottom, flare)
        self.arc = [0.0]
        for a, b in zip(self.ring, self.ring[1:]):
            self.arc.append(self.arc[-1] + math.dist(a[2], b[2]))

    def lay_ring(self, bottom, flare):
        c, hw, n = self.c, self.hw, len(self.c['rows'])
        self.ring = []
        for t in self.COLS[:-1]:
            self.ring.append([self.end(t, j, True) for j in range(n)])
        self.first = len(self.ring)
        for i, z in enumerate(self.side_z):
            col = []
            y0, belt = bottom(z), curve(c['belt'], z)
            for j, row in enumerate(c['rows']):
                y = belt if j == n - 1 else max(y0 if j == 0 else row['y'], y0 + 0.02 * j)
                y = min(y, belt - 0.02 * (n - 1 - j))
                ins = curve(row['inset'], z) if isinstance(row['inset'], list) else row['inset']
                x = hw * curve(c['plan'], z) - ins + flare(z) * (1 - j / (n - 1))
                zz = z
                if i in (0, len(self.side_z) - 1):
                    x, y, zz = self.end(1.0, j, i == 0)
                col.append((x, y, zz))
            self.ring.append(col)
        self.last = len(self.ring) - 1
        for t in reversed(self.COLS[:-1]):
            self.ring.append([self.end(t, j, False) for j in range(n)])

    def inset_at(self, j, z):
        q = self.c['rows'][j]['inset']
        return curve(q, z) if isinstance(q, list) else q

    def end(self, t, j, front):
        """Point of the nose or tail: t runs from the centre (0) to the corner (1)."""
        c = self.c
        row = (c['nose'] if front else c['tail'])[j]
        sweep = c['front_sweep'] if front else c['rear_sweep']
        corner = self.side_z[0] if front else self.side_z[-1]
        hw = self.hw * curve(c['plan'], corner) - self.inset_at(j, corner)
        # The corner must be behind the rest of the row even where the row leans back.
        d = row['back'] + sweep * t ** c.get('sweep_pow', 2.4)
        return (hw * t, row['y'], c['front'] - d if front else c['rear'] + d)

    # -- first flat coordinate --------------------------------------------------

    def n(self, t):
        """Across the nose: 0 centre, 1 corner."""
        i = next((k for k, v in enumerate(self.COLS[1:]) if t <= v), len(self.COLS) - 2)
        f = (t - self.COLS[i]) / (self.COLS[i + 1] - self.COLS[i])
        return lerp(self.arc[i], self.arc[i + 1], f)

    def t(self, t):
        """Across the tail: 0 centre, 1 corner."""
        m = len(self.arc) - 1
        i = next((k for k, v in enumerate(self.COLS[1:]) if t <= v), len(self.COLS) - 2)
        f = (t - self.COLS[i]) / (self.COLS[i + 1] - self.COLS[i])
        return lerp(self.arc[m - i], self.arc[m - i - 1], f)

    def z(self, z):
        """Along the side."""
        for i in range(self.first, self.last):
            a, b = self.ring[i][2][2], self.ring[i + 1][2][2]
            if z >= b:
                return lerp(self.arc[i], self.arc[i + 1], (a - z) / (a - b))
        return self.arc[self.last]

    # -- panels ---------------------------------------------------------------

    def add(self, b):
        c = self.c
        rows, n = c['rows'], len(c['rows'])
        b.inside = body_inside
        q = [[(self.arc[i], p[1]) for p in col] for i, col in enumerate(self.ring)]
        for i in range(len(self.ring) - 1):
            for j in range(n - 1):
                # `rows` with their own material (bumpers, sills) recolour the band above them.
                b.poly([self.ring[i][j], self.ring[i + 1][j], self.ring[i + 1][j + 1], self.ring[i][j + 1]], rows[j].get('mat', 'paint'),
                       q=[q[i][j], q[i + 1][j], q[i + 1][j + 1], q[i][j + 1]], surf='shell', grp='body')
        deck, top, half = [], n - 1, (0.0, 0.5, 1.0)
        for i in range(self.first, self.last + 1):
            if i in (self.first, self.last):  # The nose and tail edges meet the fascia, which has no crown.
                deck.append([self.end(t, top, i == self.first) for t in self.COLS])
                continue
            x, y, z = self.ring[i][top]
            deck.append([(x * t, y + self.crown(x * t, z, x), z) for t in half])

        def put(*pts):
            b.poly(pts, 'paint', q=[(p[0], p[2]) for p in pts], surf='deck', grp='body')
        for e, r in ((deck[0], deck[1]), (deck[-1], deck[-2])):  # four points on the edge meet three
            put(e[0], e[1], r[1], r[0])
            put(e[1], e[2], r[1])
            put(e[2], e[3], r[2], r[1])
        for r, q2 in zip(deck[1:-1], deck[2:-1]):
            put(r[0], r[1], q2[1], q2[0])
            put(r[1], r[2], q2[2], q2[1])
        b.smooth('body', c.get('smooth', 38))
        # Floor and wheel wells face the road and the wheels.
        b.inside = lambda m: (0, 5, m[2])
        low = [self.ring[i][0] for i in range(self.first, self.last + 1)]
        low = [p for i, p in enumerate(low) if i in (0, len(low) - 1) or round(p[2], 4) in self.floor_z]
        spine = [(0, max(p[1], 0) if p[1] < 0.45 else p[1], p[2]) for p in low]
        b.grid([[s, p] for s, p in zip(spine, low)], 'under')
        f, r0 = self.ring[0][0], low[0]
        b.poly([f, r0, (0, r0[1], r0[2])] if abs(f[2] - r0[2]) > 0.01 else [f, r0, (0, f[1], r0[2] - 0.05)], 'under')
        b.inside = body_inside
        for zc in (c['wheelbase'] / 2, -c['wheelbase'] / 2):
            a = c['radius'] + 0.045
            x = c['width'] / 2 - c['tire_width'] - 0.12
            arch = [(x, c['radius'] + a * math.sin(math.pi * k / 6), zc + a * math.cos(math.pi * k / 6)) for k in range(7)]
            b.poly([(x, 0.16, zc - a), (x, 0.16, zc + a)] + arch, 'under')

    def crown(self, x, z, hw=None):
        c = self.c
        hw = hw or self.hw * curve(c['plan'], z)
        y = curve(c['crown'], z) * (1 - min(1, abs(x) / hw) ** 2.2)
        for bx, bw, z0, z1, h in c.get('bulges', ()):  # centre x, half width, rear end, front end, height
            if z0 < z < z1:
                y += h * max(0, 1 - (abs(abs(x) - bx) / bw) ** 2) * math.sin(math.pi * (z - z0) / (z1 - z0)) ** 0.7
        return y

    def deck_y(self, z, x=0.0):
        return curve(self.c['belt'], z) + self.crown(x, z)


# --------------------------------------------------------------------- cabin


def cabin(b, c, s):
    """Greenhouse with real windows, a dark tub under it, and a driver."""
    g = c['cabin']
    pillar, roof_mat = g.get('pillar', 'paint'), g.get('roof_mat', 'paint')
    wb, wt = g['base_half'], g['roof_half']
    bulge = g.get('bulge', 0.016)

    def on_deck(x, z):
        return (x, s.deck_y(z, x) - 0.008, z)
    A = on_deck(wb * g.get('front_narrow', 0.94), g['cowl'])
    P = on_deck(wb, g['roof_mid'] + g.get('b_rake', 0))
    D = on_deck(wb * g.get('rear_base', 0.9), g['tail'])
    edge = g.get('rail', 0.035)
    B = (wt * 0.95, g['roof_y'] - edge - 0.012, g['roof_front'])
    M = (wt, g['roof_y'] - edge, g['roof_mid'])
    C = (wt * g.get('rear_narrow', 0.94), g['roof_rear_y'] - edge, g['roof_rear'])
    bow = g['screen_bow']

    def rail(p, q, v):
        """Edge between two panels with a slight outward bulge."""
        w = mix(p, q, v)
        return (w[0] + bulge * 4 * v * (1 - v), w[1], w[2])
    V, U = (0.0, 0.5, 1.0), (0.0, 0.5, 1.0)
    b.inside = lambda m: (0, 0.75, max(g['roof_rear'], min(g['roof_front'], m[2])))

    def screen(low, high, bow0, bow1, drop):
        rows = []
        for v in V:
            e = rail(low, high, v)
            y0 = s.deck_y(low[2] + bow0, 0) - 0.008 - low[1]
            row = []
            for u in U:
                k = 1 - u * u
                row.append((e[0] * u, e[1] + k * lerp(y0, drop, v), e[2] + k * lerp(bow0, bow1, v)))
            rows.append(row)
        return rows
    front = screen(A, B, bow, bow * 0.6, edge + 0.004)
    rear = screen(D, C, -g.get('rear_bow', 0.05), -0.035, edge)
    b.grid(front, pillar, pars=[[(p[0], p[1]) for p in r] for r in front], surf='front', grp='cabin')
    shallow = g.get('rear_shallow', abs(D[2] - C[2]) > (C[1] - D[1]) * 1.6)
    ax = 2 if shallow else 1
    b.grid(rear, g.get('rear_mat', pillar), pars=[[(p[0], p[ax]) for p in r] for r in rear], surf='rear', grp='cabin')
    q = g.get('quarter')
    cols = [(A, B), (P, M)] + ([(mix(P, D, q), mix(M, C, q))] if q else []) + [(D, C)]
    if q:  # The sill of the third window follows the belt, not the chord.
        e = cols[2][0]
        cols[2] = (on_deck(e[0], e[2]), cols[2][1])
    for (l0, h0), (l1, h1) in zip(cols, cols[1:]):
        grid = [[rail(l0, h0, v), rail(l1, h1, v)] for v in V]
        b.grid(grid, pillar if g.get('side_dark') else g.get('side_mat', 'paint'), pars=[[(p[2], p[1]) for p in r] for r in grid], surf='sides', grp='cabin', bend=0.004)
    roof = []
    for p, y, bz in ((B, B[1] + edge + 0.004, bow * 0.6), (M, g['roof_y'], 0), (C, g['roof_rear_y'], -0.035)):
        row = []
        for u, k in ((0, 1.0), (0.5, 0.94), (0.88, 0.62), (1.0, 0.0)):
            row.append((p[0] * u, p[1] + (y - p[1]) * k, p[2] + bz * (1 - u * u)))
        roof.append(row)
    # The end rows have to run along the screens.
    for row, scr in ((roof[0], front), (roof[-1], rear)):
        for i, u in enumerate((0, 0.5, 0.88, 1.0)):
            top = scr[-1]
            row[i] = mix(top[0], top[1], u / 0.5) if u <= 0.5 else mix(top[1], top[2], (u - 0.5) / 0.5)
    b.grid(roof, roof_mat, pars=[[(p[0], p[2]) for p in r] for r in roof], surf='roof', grp='cabin')
    b.smooth('cabin', 48)
    panels = [f for f in b.polys if f.grp == 'cabin']

    inner = []

    def window(surf, region, seal=0.014):
        inner.append((surf, inset(region, seal)))
        if seal:
            b.repaint(surf, region, 'trim')
        pieces = b.cut(surf, inset(region, seal) if seal else region)
        b.fill(pieces, 'glass', surf='glass')
    # Screens: the region runs across the centre line, the half model only has its left part.
    ap, cp = g.get('a_frame', 0.045), g.get('rear_frame', 0.05)

    def screen_region(low, high, y0, y1, m, axis, bot, top):
        lo, hi = (low[0] - m, low[axis] + y0), (high[0] - m, high[axis] + y1)
        t0 = bot / abs(hi[1] - lo[1])
        t1 = 1 - top / abs(hi[1] - lo[1])
        a, z = mix(lo, hi, t0), mix(lo, hi, t1)
        return [(-a[0], a[1]), a, z, (-z[0], z[1])]
    window('front', screen_region(A, B, 0, 0, ap, 1, 0.03, 0.012))
    if g.get('rear_window', True):
        window('rear', screen_region(D, C, 0, 0, cp, ax, g.get('rear_sill', 0.035), 0.02))

    def flat_q(p):
        return (p[2], p[1])
    for k, ((l0, h0), (l1, h1)) in enumerate(zip(cols, cols[1:])):
        outline = [flat_q(l0), flat_q(l1), flat_q(h1), flat_q(h0)]
        first, last = k == 0, k == len(cols) - 2
        if k == len(cols) - 2 and g.get('blind_rear'):
            continue
        reg = inset(outline, [0.024, g['c_pillar'] if last else 0.02, 0.022, g.get('a_pillar', 0.05) if first else 0.02])
        window('sides', chamfer(reg, g.get('corner', [0, 0.05, 0.05, 0]) if last else 0))
    # The frame seen from inside: the same panels, windows cut out, facing the driver.
    outer, b.polys = b.polys, panels
    for surf, region in inner:
        b.cut(surf, region)
    frame_in, b.polys = b.polys, outer
    for f in frame_in:
        b.polys.append(Poly([add(p, n, -0.008) for p, n in reversed(list(zip(f.p, f.n)))], 'interior'))
    cx = A[0] * 0.98
    tub(b, c, s, [(0, g['cowl'] + bow - 0.01), (cx * 0.55, g['cowl'] + bow * 0.7 - 0.01), (cx, g['cowl'] - 0.01), (P[0] - 0.015, P[2]), (D[0] * 0.98, D[2] + 0.01), (0, D[2] - g.get('rear_bow', 0.05) + 0.01)], g.get('floor', 0.36))
    furnish(b, c)
    # Mirrors on the front corner of the door glass.
    mz = g['cowl'] - g.get('mirror_back', 0.2)
    mx = curve([(z, x) for x, z in sorted(((p[-1][0], p[-1][2]) for p in s.ring[s.first:s.last + 1]), key=lambda t: t[1])], mz)
    mirror(b, mx - 0.04, s.deck_y(mz, 9) + g.get('mirror_up', 0.03), mz, g.get('mirror', 'paint'))
    # Wipers rest on the bottom of the screen, both leaning the same way.
    n = unit(newell([front[0][0], front[0][2], front[2][2], front[2][0]]))
    n = n if n[2] > 0 else tuple(-v for v in n)
    for x0, x1 in ((0.56, 0.06), (0.02, -0.46)):
        def at(x, v):
            u = min(1, abs(x) / front[0][2][0])
            k = 1 - u * u
            e = mix(A, B, v)
            p = (x, e[1] + k * lerp(s.deck_y(g['cowl'] + bow, 0) - 0.008 - A[1], edge, v), e[2] + k * lerp(bow, bow * 0.6, v))
            return add(p, n, 0.014)
        b.inside = lambda m: (0, 0.5, 0)
        b.poly([at(x0, 0.01), at(x1, 0.09), at(x1, 0.125), at(x0, 0.05)], 'trim', single=True)
    b.inside = body_inside
    return dict(A=A, B=B, M=M, C=C, D=D, P=P)


def mirror(b, x, y, z, mat='paint', w=0.15, h=0.105):
    b.box((x, y, z - 0.05), (x + w, y + h, z + 0.055), mat, taper=0.014, skip='r')
    b.inside = lambda m: (m[0], m[1], z)
    b.poly([(x + 0.02, y + 0.018, z - 0.0545), (x + w - 0.018, y + 0.018, z - 0.0545), (x + w - 0.028, y + h - 0.02, z - 0.0405), (x + 0.03, y + h - 0.02, z - 0.0405)], 'chrome')
    b.inside = body_inside


def tub(b, c, s, outline, floor, mat='interior'):
    """Takes the deck out under the cabin and hangs a dark box below the opening."""
    region = ccw(outline)
    pieces = b.cut('deck', region)
    edges = list(zip(region, region[1:] + region[:1]))
    b.inside = lambda m: (m[0] * 3 + 0.01, m[1], m[2] * 3)
    for f in pieces:
        for i in range(len(f.p)):
            j = (i + 1) % len(f.p)
            if abs(f.p[i][0]) < 1e-4 and abs(f.p[j][0]) < 1e-4:
                continue
            if any(side(f.q[i], a, e) and side(f.q[j], a, e) for a, e in edges):
                p, q = f.p[i], f.p[j]
                b.poly([p, q, (q[0], floor, q[2]), (p[0], floor, p[2])], mat)
    b.inside = lambda m: (0, -5, m[2])
    b.poly([(x, floor, z) for x, z in region], mat)
    b.inside = body_inside


def furnish(b, c, open_top=False):
    """Dash, seats, steering wheel, driver on the left."""
    g = c['cabin']
    x, hz = g.get('seat_x', 0.35), g.get('head_z', (g['roof_front'] + g['roof_mid']) / 2 - 0.12)
    top = g.get('head_y', g['roof_y'] - 0.07)
    belt = curve(c['belt'], hz)
    dash = g['cowl'] - 0.1
    b.hexa([(-0.01, belt - 0.3, dash - 0.3), (g['base_half'] * 0.93, belt - 0.3, dash - 0.3), (g['base_half'] * 0.9, belt - 0.3, dash + 0.1), (-0.01, belt - 0.3, dash + 0.1)],
           [(-0.01, belt + 0.01, dash - 0.24), (g['base_half'] * 0.93, belt - 0.01, dash - 0.24), (g['base_half'] * 0.9, belt - 0.03, dash + 0.1), (-0.01, belt, dash + 0.1)], 'interior', skip='brlf')
    # Seats lean back a little; the headrest is part of the same block.
    sb = belt - 0.32
    b.hexa([(x - 0.2, sb, hz - 0.24), (x + 0.2, sb, hz - 0.24), (x + 0.2, sb, hz - 0.1), (x - 0.2, sb, hz - 0.1)],
           [(x - 0.17, top - 0.2, hz - 0.36), (x + 0.17, top - 0.2, hz - 0.36), (x + 0.17, top - 0.2, hz - 0.25), (x - 0.17, top - 0.2, hz - 0.25)], 'seat', skip='b')
    b.hexa([(x - 0.1, top - 0.2, hz - 0.35), (x + 0.1, top - 0.2, hz - 0.35), (x + 0.1, top - 0.2, hz - 0.26), (x - 0.1, top - 0.2, hz - 0.26)],
           [(x - 0.09, top - 0.04, hz - 0.37), (x + 0.09, top - 0.04, hz - 0.37), (x + 0.09, top - 0.04, hz - 0.29), (x - 0.09, top - 0.04, hz - 0.29)], 'seat', skip='b')
    driver(b, x, top, hz, belt, dash, open_top)
    b.inside = body_inside


def driver(b, x, top, z, belt, dash, arms=False):
    r = 0.125
    hy = top - r
    # Helmet: three rings, a dark visor band in front.
    n, rings = 8, []
    for lat, k in ((-0.75, 0.72), (-0.1, 1.0), (0.45, 0.88), (1.0, 0.0)):
        rings.append([(x + math.sin(2 * math.pi * i / n) * r * k * 0.92, hy + math.sin(lat * math.pi / 2) * r, z + math.cos(2 * math.pi * i / n) * r * k * 1.08) for i in range(n + 1)])
    b.inside = lambda m: (x, hy, z)
    for a, (lo, hi) in enumerate(zip(rings, rings[1:])):
        for i in range(n):
            visor = a == 1 and i in (0, 1, 6, 7)
            pts = [lo[i], lo[i + 1], hi[i + 1], hi[i]] if a < 2 else [lo[i], lo[i + 1], hi[0]]
            b.poly(pts, 'paint_dark' if visor else 'helmet', grp='helmet', single=True)
    b.smooth('helmet', 70)
    # Shoulders and chest.
    y0, y1 = belt - 0.3, hy - 0.1
    b.hexa([(x - 0.19, y0, z - 0.14), (x + 0.19, y0, z - 0.14), (x + 0.19, y0, z + 0.08), (x - 0.19, y0, z + 0.08)],
           [(x - 0.2, y1 - 0.02, z - 0.12), (x + 0.2, y1 - 0.02, z - 0.12), (x + 0.2, y1 - 0.02, z + 0.05), (x - 0.2, y1 - 0.02, z + 0.05)], 'suit', skip='bk', single=True)
    b.hexa([(x - 0.2, y1 - 0.02, z - 0.12), (x + 0.2, y1 - 0.02, z - 0.12), (x + 0.2, y1 - 0.02, z + 0.05), (x - 0.2, y1 - 0.02, z + 0.05)],
           [(x - 0.08, y1 + 0.05, z - 0.07), (x + 0.08, y1 + 0.05, z - 0.07), (x + 0.08, y1 + 0.05, z + 0.03), (x - 0.08, y1 + 0.05, z + 0.03)], 'suit', skip='b', single=True)
    # Steering wheel, tilted, seen from both sides.
    wz, wy, wr = min(dash - 0.27, z + 0.47), min(belt + 0.03, hy - 0.2), 0.175
    k = 8

    def rim(rad, i):
        a = 2 * math.pi * i / k
        return (x + math.cos(a) * rad, wy + math.sin(a) * rad * 0.92, wz + math.sin(a) * rad * 0.38)
    for i in range(k):
        q = [rim(wr, i), rim(wr, i + 1), rim(wr * 0.84, i + 1), rim(wr * 0.84, i)]
        for flip, back in ((False, False), (True, True)):
            b.polys.append(Poly(list(reversed(q)) if flip else q, 'trim', single=True, back=back))
    if arms:
        for sx in (-1, 1):
            a, h = (x + sx * 0.2, y1 - 0.09, z), (x + sx * 0.15, wy + 0.02, wz - 0.02)
            w = 0.04
            b.hexa([add(a, (-w, -w, 0)), add(a, (w, -w, 0)), add(h, (w * 0.8, -w, 0)), add(h, (-w * 0.8, -w, 0))],
                   [add(a, (-w, w, 0)), add(a, (w, w, 0)), add(h, (w * 0.8, w * 0.6, 0)), add(h, (-w * 0.8, w * 0.6, 0))], 'suit', skip='bk', single=True)


# ------------------------------------------------------------------- details


def line_v(b, s, z, y0, y1=None, w=0.01, slant=0.0):
    """Vertical shut line on the side; `slant` moves its top back."""
    top = y1 or curve(s.c['belt'], z) - 0.004
    a, e = s.z(z), s.z(z - slant)
    b.decal('shell', [(a, y0), (a + w, y0), (e + w, top), (e, top)], 'trim', lift=0.005)


def line_h(b, s, z0, z1, y, w=0.009):
    b.decal('shell', rect(s.z(z0), s.z(z1), y, y + w), 'trim', lift=0.005)


def deck_line(b, z, x, w=0.01, surf='deck', x0=-1):
    b.decal(surf, rect(x0, x, z, z + w), 'trim', lift=0.005)


def deck_side(b, p, q, w=0.009, surf='deck'):
    """Shut line on the deck between two (x, z) points."""
    dx, dz = q[0] - p[0], q[1] - p[1]
    ln = math.hypot(dx, dz)
    nx, nz = -dz / ln * w, dx / ln * w
    b.decal(surf, [p, q, (q[0] + nx, q[1] + nz), (p[0] + nx, p[1] + nz)], 'trim', lift=0.005)


def handle(b, s, z, y, mat='trim'):
    a = s.z(z)
    b.decal('shell', rect(a, a + 0.15, y, y + 0.032), mat, lift=0.014)
    b.decal('shell', rect(a + 0.01, a + 0.14, y - 0.02, y + 0.002), 'under', lift=0.003)


def fuel_cap(b, s, z, y, r=0.075):
    """Filler flap: a picture of its shut line, on the left side only."""
    a, n = s.z(z), len(b.polys)
    b.decal('shell', rect(a - r, a + r, y - r, y + r), 'flap', lift=0.0025, picture=True)
    for f in b.polys[n:]:
        f.single = True


def badge(b, s, t0, t1, y0, y1):
    """Model name on the tail, left of the plate only."""
    n = len(b.polys)
    b.decal('shell', rect(s.t(t0), s.t(t1), y0, y1), 'badge', picture=True)
    for f in b.polys[n:]:
        f.single = True


def plate(b, z, y, front, w=0.23, h=0.055, lean=0.0):
    sgn = 1 if front else -1
    b.inside = lambda m: (0, y, z - sgn)
    # The picture starts on the left of someone standing in front of it.
    q = [(-w * sgn, y - h, z), (w * sgn, y - h, z), (w * sgn, y + h, z - lean * sgn), (-w * sgn, y + h, z - lean * sgn)]
    b.poly(q, 'plate', uv=[(0, 0), (1, 0), (1, 1), (0, 1)], single=True)
    b.inside = body_inside


def ducktail(b, s, z0, z1, h, half, mat='paint'):
    """Lip spoiler that grows out of the boot lid."""
    y0, y1, w = s.deck_y(z0, half) - 0.02, s.deck_y(z1, half) - 0.02, half * 0.94
    b.hexa([(-0.001, y0, z0 - 0.03), (half, y0, z0), (half, y1, z1), (-0.001, y1, z1)],
           [(-0.001, y0 + h + 0.02, z0 - 0.05), (w, y0 + h + 0.015, z0 - 0.02), (w, y1 + 0.022, z1), (-0.001, y1 + 0.03, z1)], mat, skip='br')


def wing(b, z0, z1, y, half, t=0.03, mat='paint', rise=0.02, plates=None, post=None):
    """Rear wing: a flat board with a kicked-up tail, end plates and posts."""
    b.hexa([(-0.001, y, z0), (half, y, z0), (half, y - rise, z1), (-0.001, y - rise, z1)],
           [(-0.001, y + t, z0), (half, y + t, z0), (half, y - rise + t * 0.6, z1), (-0.001, y - rise + t * 0.6, z1)], mat, skip='r')
    if plates:
        d, h = plates
        b.box((half - 0.002, y - h * 0.55, z0 - 0.02), (half + d, y + h * 0.45, z1 + 0.02), mat, taper=0.004)
    if post:
        x, w, base, pz0, pz1, pm = post
        b.hexa([(x, base, pz0 + 0.05), (x + w, base, pz0 + 0.05), (x + w, base, pz1 + 0.05), (x, base, pz1 + 0.05)],
               [(x, y, pz0), (x + w, y, pz0), (x + w, y, pz1), (x, y, pz1)], pm, skip='bt')


# --------------------------------------------------------------------- wheels


def wheel(name, spec, left):
    """Wheel with its outer face towards +x (left) or -x; origin at the hub.

    Materials the game treats specially: `rim` (spokes) is hidden at speed and `blur`,
    a disc with a smeared picture, takes its place.
    """
    r, w = spec['radius'], spec['tire_width']
    seg, rr = 14, spec['radius'] * spec['rim_ratio']
    hw = w / 2
    b = Builder()

    def ring(rad, x, n=seg):
        return [(x, math.cos(2 * math.pi * k / n) * rad, math.sin(2 * math.pi * k / n) * rad) for k in range(n + 1)]

    def pic(pts, rad):
        return [(0.5 + p[2] / rad / 2, 0.5 + p[1] / rad / 2) for p in pts]

    def face(rad, x, mat, n=seg, uv=False):
        pts = ring(rad, x, n)[:-1]
        b.poly(pts, mat, uv=pic(pts, rad) if uv else None, single=True)
    b.inside = lambda m: (0, 0, 0)
    b.grid([ring(rr, hw - 0.004), ring(r, hw - 0.012)], 'tire', grp='wall', single=True)
    b.grid([ring(r, hw - 0.012), ring(r, -hw + 0.004)], 'tire', grp='tread', single=True)
    b.inside = lambda m: (0.5, 0, 0)
    face(r - 0.004, -hw + 0.004, 'tire')
    b.inside = lambda m: (-1, m[1] * 1.7, m[2] * 1.7)
    b.grid([ring(rr, hw - 0.004), ring(rr * 0.92, hw - 0.012)], 'lip', grp='lip', single=True)
    b.grid([ring(rr * 0.92, hw - 0.012), ring(rr * 0.88, hw - spec['dish'] - 0.05)], spec.get('barrel', 'lip'), grp='barrel', single=True)
    b.inside = lambda m: (-1, 0, 0)
    face(rr * 0.9, hw - spec['dish'] - 0.05, 'under')
    face(rr * 0.74, hw - spec['dish'] - 0.044, 'disc', 10, uv=True)
    face(rr * 0.925, hw - 0.014, 'blur', uv=True)
    # Spokes from the hub to the lip: a face each, and flanks where there are few of them.
    n, front, dish = spec['spokes'], hw - 0.012, hw - spec['dish']
    R1, R0 = rr * 0.935, rr * spec.get('hub', 0.2)
    aw, bw, mat = spec['spoke_out'], spec['spoke_in'], 'rim'

    def at(rad, ang, x):
        return (x, math.cos(ang) * rad, math.sin(ang) * rad)
    for k in range(n):
        for off in ((-spec['split'], spec['split']) if spec.get('split') else (0,)):
            a = 2 * math.pi * (k + 0.5) / n
            o0, o1 = at(R1, a + off - aw, front), at(R1, a + off + aw, front)
            i0, i1 = at(R0, a + off * 0.35 - bw, dish), at(R0, a + off * 0.35 + bw, dish)
            b.inside = lambda m: (-1, 0, 0)
            b.poly([i0, i1, o1, o0], mat, single=True)
            mid = at((R0 + R1) / 2, a + off * 0.7, dish)
            b.inside = lambda m, mid=mid: (m[0], mid[1], mid[2])
            for p, q in ((i0, o0), (i1, o1)) if n * (2 if spec.get('split') else 1) < 7 else ():
                b.poly([p, q, (q[0] - 0.03, q[1], q[2]), (p[0] - 0.03, p[1], p[2])], mat, single=True)
    b.inside = lambda m: (-1, 0, 0)
    face(rr * spec.get('hub', 0.2) * 1.25, dish + 0.004, mat, 8)
    s = 1 if left else -1
    front_axle = name[-2] == 'F'
    x = spec['track_f' if front_axle else 'track_r'] / 2 * s
    z = spec['wheelbase'] / 2 * (1 if front_axle else -1)
    ob = b.build(name, mirror_all=not left)
    ob.location = to_bl((x, r, z))
    # The caliper steers with the wheel but does not spin, so it is an object of its own.
    # It sits behind the front axle and ahead of the rear one.
    b2 = Builder()
    cx, cr = hw - spec['dish'] - 0.05, rr * 0.62

    def cal(rad, ang, xx):
        return (xx, math.sin(ang) * rad, -math.cos(ang) * rad * (1 if front_axle else -1))
    lo = [cal(cr * 0.75, -0.5, cx - 0.04), cal(cr * 0.75, -0.5, cx + 0.032), cal(cr * 0.75, 0.5, cx + 0.032), cal(cr * 0.75, 0.5, cx - 0.04)]
    hi = [cal(cr * 1.26, -0.38, cx - 0.04), cal(cr * 1.26, -0.38, cx + 0.032), cal(cr * 1.26, 0.38, cx + 0.032), cal(cr * 1.26, 0.38, cx - 0.04)]
    b2.hexa(lo, hi, spec.get('caliper', 'disc'), skip='r', single=True)
    ob2 = b2.build(name.replace('wheel', 'caliper'), mirror_all=not left)
    ob2.location = to_bl((x, r, z))
    return b.triangles()


def wheels(c):
    return sum(wheel(f'wheel_{n}', c, n[1] == 'L') for n in ('FL', 'FR', 'RL', 'RR'))


# -------------------------------------------------------------------- output


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def finish(name, out_dir, blend_dir, preview=None):
    import os
    tris = 0
    lo, hi = [9, 9, 9], [-9, -9, -9]
    for ob in bpy.data.objects:
        me = ob.data
        me.calc_loop_triangles()
        blur = {i for i, m in enumerate(me.materials) if m.name == 'blur'}
        tris += sum(t.material_index not in blur for t in me.loop_triangles)
        if ob.name == 'body':
            for v in me.vertices:
                p = (v.co[0], v.co[2], -v.co[1])
                if p[1] > 0.735 and abs(p[0]) > hi[0]:
                    continue  # mirrors do not count as width
                lo, hi = [min(a, q) for a, q in zip(lo, p)], [max(a, q) for a, q in zip(hi, p)]
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(blend_dir, name + '.blend'), compress=True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, name + '.glb'), export_format='GLB', export_yup=True, export_apply=True, export_animations=False, export_cameras=False, export_lights=False)
    size = os.path.getsize(os.path.join(out_dir, name + '.glb')) / 1024
    print(f'CAR {name}: {tris} triangles, {size:.0f} kB, x {lo[0]:.3f}..{hi[0]:.3f} y {lo[1]:.3f}..{hi[1]:.3f} z {lo[2]:.3f}..{hi[2]:.3f}')
    if preview:
        render(name, preview)


VIEWS = {'front': (3.7, 1.35, 5.7), 'rear': (-3.5, 1.6, -5.9), 'side': (7.4, 0.9, 0.0), 'top': (2.4, 5.6, -3.9)}


def render(name, out, views=VIEWS):
    """Quick Cycles contact sheet for eyeballing a model without the game."""
    import os
    from mathutils import Vector
    # Show back faces as holes, the way the game will.
    for m in bpy.data.materials:
        t = m.node_tree
        shader, output = t.nodes['Principled BSDF'], t.nodes['Material Output']
        mixer, hole, geo = t.nodes.new('ShaderNodeMixShader'), t.nodes.new('ShaderNodeBsdfTransparent'), t.nodes.new('ShaderNodeNewGeometry')
        t.links.new(geo.outputs['Backfacing'], mixer.inputs[0])
        t.links.new(shader.outputs[0], mixer.inputs[1])
        t.links.new(hole.outputs[0], mixer.inputs[2])
        last = mixer
        if m.name in ('glass', 'lens'):
            last = t.nodes.new('ShaderNodeMixShader')
            last.inputs[0].default_value = 0.45 if m.name == 'glass' else 0.2
            t.links.new(hole.outputs[0], last.inputs[1])
            t.links.new(mixer.outputs[0], last.inputs[2])
        t.links.new(last.outputs[0], output.inputs[0])
        if m.name == 'blur':
            t.links.new(hole.outputs[0], output.inputs[0])
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 10
    sc.cycles.use_denoising = False
    sc.cycles.max_bounces = 4
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 5
    sc.render.resolution_x, sc.render.resolution_y = 720, 405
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
    ground = bpy.data.materials.new('ground')
    ground.use_nodes = True
    ground.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.09, 0.09, 0.1, 1)
    me.materials.append(ground)
    sc.collection.objects.link(bpy.data.objects.new('ground', me))
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 48
    sc.collection.objects.link(cam)
    sc.camera = cam
    for tag, pos in views.items():
        cam.location = Vector(to_bl(pos))
        d = Vector(to_bl((0, 0.55, 0))) - cam.location
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(out, f'{name}-{tag}.png')
        bpy.ops.render.render(write_still=True)
