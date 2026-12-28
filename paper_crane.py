"""Paper Crane, video version: turns your message into a glowing 3D object made of its own letters.

    python paper_crane.py                 asks you a few questions, then renders a vertical video
    python paper_crane.py --yes           uses the settings below without asking
    python paper_crane.py --help          every option

Needs: numpy, opencv-python, pillow. Uses ffmpeg if it is installed.
"""
import argparse, inspect, io, keyword, os, shutil, subprocess, sys, time, tokenize
from functools import lru_cache
from multiprocessing import Pool
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# ───────────────────────────── change these ─────────────────────────────
SETTINGS = dict(
    shape="crane",                 # crane, vinyl
    message="Dinner on Friday? I'll cook.",
    to="you",
    sender="",                     # signature under the message, empty = none
    opening="Send this to your person.",   # line at the top, empty = none
    theme="ice",                   # ice, gold, rose, violet, mono
    handle="@ericsamuel.dev",
    seconds=12.8,
    code=True,                     # scroll this script's own code along the bottom
    out="",                        # empty = <shape>-<theme>.mp4
)
THEMES = {  # shadow, main color, highlight, accent (0-255 RGB)
    "ice":    [(8, 38, 120), (30, 140, 255), (190, 240, 255), (255, 50, 165)],
    "gold":   [(90, 34, 6), (255, 150, 40), (255, 236, 190), (255, 80, 60)],
    "rose":   [(95, 6, 40), (255, 60, 110), (255, 215, 220), (255, 190, 90)],
    "violet": [(44, 14, 120), (140, 85, 255), (230, 215, 255), (60, 230, 220)],
    "mono":   [(45, 48, 56), (165, 172, 185), (255, 255, 255), (255, 170, 60)],
}
# ─────────────────────────────────────────────────────────────────────────
FPS, W, H = 30, 1080, 1920
FONTS = ["/System/Library/Fonts/Menlo.ttc", "C:/Windows/Fonts/consola.ttf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"]
FONT = next((f for f in FONTS if os.path.exists(f)), None)


def font(px):
    return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default(px)


def ease(t):
    t = np.clip(t, 0, 1)
    return t * t * t * (t * (t * 6 - 15) + 10)


def soft(t):
    """Like ease, but with shorter pauses at the ends, so chained moves flow."""
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def clean(s):
    s = s.replace("’", "'").replace("“", '"').replace("”", '"').replace("—", "-")
    return " ".join("".join(c for c in s if c.isprintable() and ord(c) < 0x250).split())


# ───────────── shapes: every letter is a point with a birth time ─────────────
A = np.radians([-45, 45, 135, 225])
SQ2 = np.sqrt(2)


def az(a, r, y):
    return np.array([np.cos(a) * r, y, np.sin(a) * r])


def assemble(O, M, C):
    v = [O, *M]
    for k in range(4):
        a, b, c = M[(k + 3) % 4], M[k], C[k]
        v += [lerp(O, c, .4), lerp(O, c, .78), c, lerp(a, c, .4), lerp(a, c, .78), lerp(b, c, .4), lerp(b, c, .78)]
    return np.array(v)


def rigid(phi):
    """Exact paper fold: phi=90deg is a flat sheet, phi=0 is the folded square base."""
    a, b = np.sin(phi), SQ2 * np.cos(phi)
    psi = np.arctan2(a, b) + np.arccos(1 / max(1, np.hypot(a, b)))
    return assemble(np.zeros(3), [az(q + np.pi / 4, np.sin(psi), -np.cos(psi)) for q in A],
                    [az(q, SQ2 * np.sin(phi), -SQ2 * np.cos(phi)) for q in A])


FLAT = rigid(np.pi / 2)
NARROW = assemble(np.zeros(3), [az(q + np.pi / 4, .2, -.72) for q in A], [az(q, .1, -1.41) for q in A])
TRIS = []
for _k in range(4):
    for _m, _o in ((1 + (_k + 3) % 4, 3), (1 + _k, 5)):
        r1, r2, c, s1, s2 = (5 + _k * 7 + j for j in (0, 1, 2, _o, _o + 1))
        for t in ((0, _m, r1), (_m, s1, r1), (r1, s1, r2), (s1, s2, r2), (r2, s2, c)):
            p, q, r = FLAT[list(t)]
            up = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2])
            TRIS.append(t if up > 0 else (t[0], t[2], t[1]))
TRIS = np.array(TRIS)


def crane_pose(flap):
    def wing(s):
        def f(x, y, z):
            g, d = flap * (.35 + .65 * z / 1.35), z - .08
            return [x, y + d * np.sin(g), s * (.08 + d * np.cos(g))]
        return dict(r1=f(0, .24, .46), r2=f(-.05, .33, .98), C=f(-.12, .34, 1.38), h1=f(.25, .16, .44),
                    h2=f(.08, .30, .96), t1=f(-.3, .16, .44), t2=f(-.2, .30, .96))
    a, b = wing(1), wing(-1)
    p = [[0, .2, 0], [.3, -.3, .09], [-.3, -.3, .09], [-.3, -.3, -.09], [.3, -.3, -.09],
         [.36, .1, 0], [.76, .8, 0], [1.12, .6, 0], [.52, -.03, -.05], [.86, .72, -.035], [.52, -.03, .05], [.86, .72, .035],
         *(a[k] for k in ("r1", "r2", "C", "h1", "h2", "t1", "t2")),
         [-.36, .08, 0], [-.86, .58, 0], [-1.16, .92, 0], [-.5, -.02, .05], [-.93, .52, .025], [-.5, -.02, -.05], [-.93, .52, -.025],
         *(b[k] for k in ("r1", "r2", "C", "t1", "t2", "h1", "h2"))]
    p = np.array(p, float)
    return np.stack([p[:, 0] * np.cos(A[0]) + p[:, 2] * np.cos(A[1]), p[:, 1],
                     p[:, 0] * np.sin(A[0]) + p[:, 2] * np.sin(A[1])], 1)


def swing(a, b, t):
    la, lb = np.linalg.norm(a), np.linalg.norm(b)
    if min(la, lb) < 1e-4:
        return lerp(a, b, t)
    w = np.arccos(np.clip(a @ b / la / lb, -1, 1))
    if w < .01 or w > 3.1:
        return lerp(a, b, t)
    return (a * np.sin((1 - t) * w) / la + b * np.sin(t * w) / lb) / np.sin(w) * lerp(la, lb, t)


def paper(f, flap):
    """f: 0 flat sheet, 1 square base, 2 narrow base, 3 crane."""
    if f <= 1:
        return rigid(lerp(np.pi / 2, .14, soft(f)))
    if f <= 2:
        return lerp(rigid(.14), NARROW, soft(f - 1))
    c, t = crane_pose(flap), f - 2
    out = []
    for i, p in enumerate(NARROW):
        k = -1 if i < 5 else (i - 5) // 7
        u = soft(t) if k < 0 else soft((t - .25) / .75) if k % 2 else soft(t / .72)
        out.append(swing(p, c[i] - c[0], u) + c[0] * soft(t))
    return np.array(out)


def rot_y(p, a):
    c, s = np.cos(a), np.sin(a)
    return np.stack([p[..., 0] * c - p[..., 2] * s, p[..., 1], p[..., 0] * s + p[..., 2] * c], -1)


class Crane:
    """A sheet of writing that folds itself into a paper crane."""
    beats = (2.15, 3.5, 4.1, 5.7)     # seconds: fold starts, square base, narrow base, crane done
    done = beats[-1]
    vanish, rise, text_out = 1.0, 210, (1.9, .9)     # seconds to fade, pixels to float, when the message fades

    def __init__(self, o, rng):
        text, cw, ch = o["message"] + "  ", .0148, .0235
        xs, ys = np.arange(-.985, .985, cw), np.arange(-.98, .985, ch)
        gx, gy = np.meshgrid(xs, ys)
        x, y = gx.ravel(), gy.ravel()
        chars = [text[(c + 7 * r) % len(text)] for r in range(len(ys)) for c in range(len(xs))]   # shifted rows avoid stripes
        edge = np.zeros(len(x))
        # creases and border: accent letters that make the folds readable
        s = np.arange(-1, 1.0001, .0125)
        one = np.ones_like(s)
        lines = [(s, s), (s, -s), (s, one * .998), (s, -one * .998), (one * .998, s), (-one * .998, s), (s, 0 * s), (0 * s, s)]
        for lx, ly in lines:
            x, y = np.r_[x, lx * .998], np.r_[y, ly * .998]
            chars += [text[i % len(text)] for i in range(len(s))]
            edge = np.r_[edge, np.ones(len(s))]
        keep = np.array([c != " " for c in chars])
        self.x, self.y, self.edge = x[keep], y[keep], edge[keep]
        self.chars = [c for c, k in zip(chars, keep) if k]
        n = len(self.x)
        # written from the middle rows outward, left to right, with a little scatter
        self.birth = np.where(self.edge > 0, 1.35 + .6 * np.hypot(self.x, self.y) / SQ2 + .1 * rng.random(n),   # folds light up from the center
                              1.25 * np.abs(self.y) + .5 * (self.x + 1) / 2 + .12 * rng.random(n) - .55)
        # letters let go from tail to head, float up and fade
        self.death = o["seconds"] - 2.75 + 1.25 * ((self.x - self.y) / 2 + 1) / 2 + .3 * rng.random(n)
        self.seed = rng.random(n)
        self.tip = np.clip((np.minimum(np.abs(self.x), np.abs(self.y)) - .5) / .5, 0, 1) ** 1.3   # 1 at the paper's corners
        self.tri, self.bary = np.zeros(n, int), np.zeros((n, 3))
        self.bdx = np.zeros((n, 3))
        best = np.full(n, -9.)
        P = np.stack([self.x, self.y], 1)
        for i, t in enumerate(TRIS):
            a, b, c = FLAT[t][:, [0, 2]]
            m = np.linalg.inv(np.stack([b - a, c - a], 1))
            uv, d = (P - a) @ m.T, np.array([.01, 0]) @ m.T
            w = np.column_stack([1 - uv.sum(1), uv])
            hit = w.min(1) > best
            best[hit] = w.min(1)[hit]
            self.tri[hit], self.bary[hit] = i, w[hit]
            self.bdx[hit] = [-d.sum(), *d]
        self.cell = .0245
        self.area0 = self._area(FLAT)

    @staticmethod
    def _area(v):
        a, b, c = (v[TRIS[:, i]] for i in range(3))
        return np.linalg.norm(np.cross(b - a, c - a), axis=1)

    def frame(self, t, o):
        f = np.interp(t, self.beats, (0, 1, 2, 3))
        since = max(0., t - self.done)
        settled = ease(since / .9)
        # the wings open with one big beat, then breathe
        beat = .55 * np.exp(-since * 1.5) * np.sin(since * 6.2) * min(1, since * 4)
        v = paper(f, .16 + beat + .10 * np.sin(since * 2.0) * settled)
        k = soft(f / 1.7)
        turn = np.radians(50) * soft(f - 2) + np.radians(24) * ease(since / 5.3)      # one slow, continuous turn
        v = rot_y(v, turn)
        # height follows a smooth path; tying it to the lowest point makes the motion lurch
        v[:, 1] += lerp(-lerp(0, v[:, 1].min(), k) if f < 2 else 1.41, .3, soft(f - 2)) + (.09 * settled + .035 * np.sin(since * 2.0 + .6) * settled)
        a, b, c = (v[TRIS[:, i]] for i in range(3))
        n = np.cross(b - a, c - a)
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        verts = v[TRIS[self.tri]]
        p = np.einsum("ij,ijk->ik", self.bary, verts)
        q = p + np.einsum("ij,ijk->ik", self.bdx, verts)
        size = self.cell * np.clip(np.sqrt(self._area(v) / self.area0), .5, 1.05)[self.tri]
        lit = np.abs(n @ np.array([-.45, .8, .42]))[self.tri]
        # fresh ink is bright, then cools down until the folding starts
        ink = .34 + .75 * np.exp(-np.clip(t - self.birth, 0, 9) * 2.2)
        val = lerp(ink, .13 + .92 * lit ** 1.9, k) * (.78 + .44 * self.seed)
        val = np.where(self.edge > 0, np.maximum(val, .62), val)
        # a band of light runs from tail to head as the crane completes, and once more later
        for start in (self.done - .25, self.done + 2.7):
            val = val + .8 * np.exp(-((self.x - self.y) / 2 - (t - start) * 1.7 + 1.15) ** 2 / .022)
        acc = np.maximum(self.edge * lerp(1, .9, k), .75 * self.tip * k)
        cam = dict(el=lerp(1.45, .58, k), at=[0, lerp(0, .62, k), 0],
                   wide=lerp(lerp(.46, 1.14, ease((t + .15) / 2.1)), 1.40, k) - .52 * np.exp(-((f - 1.7) / .4) ** 2) + .16 * np.exp(-((f - 2.5) / .22) ** 2)
                   - .14 * ease(since / 4))
        return p, q, size, val, acc, cam, k

    def glow(self, t):
        """Extra glow: builds during the last fold, peaks as the crane completes."""
        s = t - self.done
        return 1 + (.75 * np.exp(-s * 1.9) if s > 0 else .75 * np.exp(s * 3.2))


class Vinyl:
    """A record whose grooves are the message, pressed letter by letter, then played."""
    drop, a_needle = 4.6, np.radians(38)
    vanish, rise, text_out = .3, 60, (.7, .5)

    def glow(self, t):
        return 1

    def __init__(self, o, rng):
        text, r, a, i = o["message"] + "   ", .955, 0., 0
        cw, pitch = .0195, .0335
        rs, an, chars = [], [], []
        while r > .40:
            rs.append(r); an.append(-a); chars.append(text[i % len(text)])
            i, a, r = i + 1, a + cw / r, r - pitch * cw / r / (2 * np.pi)
        kind = [0] * len(rs)
        for rr, step in ((.99, .0125), (1.003, .0125), (.352, .0125)):
            m = int(2 * np.pi * rr / step)
            rs += [rr] * m; an += list(-np.arange(m) * 2 * np.pi / m); chars += [text[j % len(text)] for j in range(m)]; kind += [1] * m
        # label: tiny letters, brighter where the name is
        mask, d = Image.new("L", (600, 600)), None
        d = ImageDraw.Draw(mask)
        for s, y, big in (("FOR", 175, 86), (o["to"].upper(), 385, 170)):
            px = big
            while d.textlength(s, font=font(px)) > 470 and px > 20:
                px -= 4
            d.text((300, y), s, font=font(px), fill=255, anchor="mm", stroke_width=3, stroke_fill=255)
        mask = np.array(mask) / 255.
        g = np.arange(-.335, .336, .0098)
        lx, ly = (m.ravel() for m in np.meshgrid(g, g))
        lr = np.hypot(lx, ly); ok = (lr < .335) & (lr > .028); lx, ly, lr = lx[ok], ly[ok], lr[ok]
        name = mask[((ly / .35 + 1) * 299).astype(int), ((lx / .35 + 1) * 299).astype(int)]
        rs += list(lr); an += list(np.arctan2(ly, lx)); kind += [2] * len(lr)
        chars += [text.replace(" ", "")[j % len(text.replace(" ", ""))] for j in range(len(lr))]
        # tonearm
        pv, rest = np.array([1.12, .13, -.72]), []
        ndl = np.array([np.cos(self.a_needle) * .86, .03, np.sin(self.a_needle) * .86])
        for u in np.arange(0, 1, .0085):
            for w in np.arange(0, 2 * np.pi, np.pi / 3):
                bend = np.array([.07 * np.sin(u * np.pi) ** 2, .03 * np.sin(u * np.pi), 0])
                wide = .05 if u > .88 else .02
                rest.append(lerp(pv, ndl, u) + bend + np.array([np.cos(w) * wide, np.sin(w) * .016, np.sin(w) * wide * .4]))
        for rr in np.arange(.02, .105, .016):
            for w in np.arange(0, 2 * np.pi, .016 / rr):
                rest.append(pv + [np.cos(w) * rr, .02, np.sin(w) * rr])
        self.arm, self.pv = np.array(rest), pv
        self.nd = len(rs)
        n = self.nd + len(rest)
        chars += [text.replace(" ", "")[j % len(text.replace(" ", ""))] for j in range(len(rest))]
        self.r, self.a, kind = np.array(rs), np.array(an), np.array(kind + [3] * len(rest))
        self.name = np.r_[np.zeros(self.nd - len(name)), name, np.zeros(len(rest))]
        self.kind, self.seed = kind, rng.random(n)
        gr = np.clip((.955 - np.r_[self.r, np.full(len(rest), .4)]) / .56, 0, 1)
        self.birth = np.choose(kind, [-1.0 + 3.6 * gr, -.3 + 1.2 * self.seed, 2.5 + 1.0 * self.seed, 3.0 + .8 * self.seed])
        self.death = o["seconds"] - .75 + .6 * rng.random(n)
        self.keep = np.array([c != " " for c in chars])
        self.chars = [c for c, k in zip(chars, self.keep) if k]
        self.birth, self.death, self.seed = (z[self.keep] for z in (self.birth, self.death, self.seed))

    def frame(self, t, o):
        spin = .35 * t + 1.15 * max(0, t - self.drop + .8) ** 2 / (max(0, t - self.drop + .8) + 1.2) - 1.1
        a = self.a + spin
        born = np.zeros(len(self.kind)); born[self.keep] = self.birth
        e = ease((t - born[:self.nd]) / .9)
        rr = self.r + (1 - e) * .5 * (self.kind[:self.nd] == 0)
        aa = a - (1 - e) * .8 * (self.kind[:self.nd] == 0)
        y = (1 - e) * .55 * (self.kind[:self.nd] == 0)
        disc = np.stack([np.cos(aa) * rr, y, np.sin(aa) * rr], 1)
        tan = np.stack([np.sin(aa), aa * 0, -np.cos(aa)], 1)
        isl = self.kind[:self.nd] == 2
        tan[isl] = [np.cos(spin), 0, np.sin(spin)]
        off = (1 - ease((t - self.drop + 1.3) / 1.2)) * .42
        arm = rot_y(self.arm - self.pv, -off) + self.pv
        arm[:, 1] += .1 * (1 - ease((t - self.drop + .25) / .35)) * np.clip(np.linalg.norm(self.arm - self.pv, axis=1), 0, 1)
        p = np.concatenate([disc, arm])
        q = p + .01 * np.concatenate([tan, np.tile([1., 0, 0], (len(arm), 1))])
        th = np.concatenate([aa, np.zeros(len(arm))])
        sheen = np.clip(np.cos(2 * (th + .75)), 0, 1) ** 9 * .75 + np.clip(np.cos(2 * (th - .55)), 0, 1) ** 22 * .3
        val = np.choose(self.kind, [.27 + sheen, .55 + sheen * .6, .16 + 1.25 * self.name, np.full(len(th), .95)])
        play = ease((t - self.drop) / .5)
        rad = np.r_[self.r, np.full(len(arm), 9)]
        behind = (th - self.a_needle) % (2 * np.pi)
        hot = play * np.exp(-behind * 1.5) * np.exp(-((rad - .87) / .055) ** 2) * (self.kind == 0)
        val = (val + hot * 1.3) * (.85 + .3 * np.r_[np.zeros(0), np.interp(np.arange(len(th)) % 97, [0, 96], [0, 1])])
        acc = np.choose(self.kind, [np.clip(hot * 1.6, 0, 1), np.full(len(th), .8), np.where(self.name > .5, .15, 1.), np.zeros(len(th))])
        size = np.choose(self.kind, [.0315, .022, .0165, .024])
        z = ease(t / 3.2)
        cam = dict(el=lerp(.62, .95, z) + .05 * np.sin(t * .6), at=[.05, .0, 0], wide=lerp(.74, 1.25, z))
        k = self.keep
        return p[k], q[k], size[k], val[k], acc[k], cam, 1.


SHAPES = {"crane": Crane, "vinyl": Vinyl}
ANGLES = 48


# ───────────────────────────── drawing letters ─────────────────────────────
@lru_cache(maxsize=60000)
def sprite(ch, px, ang):
    """One letter at one size and angle, as a small brightness image."""
    n = int(px * 1.5) | 1
    im = Image.new("L", (n * 4, n * 4))
    ImageDraw.Draw(im).text((n * 2, n * 2), ch, font=font(px * 4), fill=255, anchor="mm", stroke_width=1, stroke_fill=255)
    im = im.rotate(-ang * 360 / ANGLES, Image.BICUBIC).resize((n, n), Image.BOX)
    return np.pad(np.asarray(im, np.float32) / 255, ((0, 1), (0, 1)))


def splat(img, x, y, px, ang, chars, rgb):
    h, w = img.shape[:2]
    flat = img.reshape(-1, 3)
    for s in np.unique(px):
        idx = np.flatnonzero(px == s)
        S = np.stack([sprite(chars[i], int(s), int(ang[i])) for i in idx])
        n = S.shape[1]
        fx, fy = x[idx] - n / 2, y[idx] - n / 2
        ix, iy = np.floor(fx).astype(int), np.floor(fy).astype(int)
        ax, ay = (fx - ix)[:, None, None].astype(np.float32), (fy - iy)[:, None, None].astype(np.float32)
        S = S * (1 - ax) + np.roll(S, 1, 2) * ax      # sub-pixel placement keeps slow motion smooth
        S = S * (1 - ay) + np.roll(S, 1, 1) * ay
        X, Y = ix[:, None, None] + np.arange(n)[None, None], iy[:, None, None] + np.arange(n)[None, :, None]
        X, Y = np.broadcast_arrays(X, Y)
        ok = (X >= 0) & (X < w) & (Y >= 0) & (Y < h) & (S > .004)
        at, amp = (Y * w + X)[ok], S[ok]
        who = np.broadcast_to(np.arange(len(idx))[:, None, None], S.shape)[ok]
        for c in range(3):
            flat[:, c] += np.bincount(at, amp * rgb[idx, c][who], w * h).astype(np.float32)


def words(img, text, cy, px, rgb, alpha, scale, reveal=None):
    """Centered, wrapped text. reveal = how many words are visible."""
    if not text or alpha <= .004:
        return
    f, lines = font(int(px * scale)), [[]]
    for i, w in enumerate(text.split()):
        if lines[-1] and f.getlength(" ".join([q for _, q in lines[-1]] + [w])) > W * scale * .82:
            lines.append([])
        lines[-1].append((i, w))
    im = Image.new("L", (img.shape[1], img.shape[0]))
    d = ImageDraw.Draw(im)
    for r, line in enumerate(lines):
        x = (img.shape[1] - f.getlength(" ".join(q for _, q in line))) / 2
        y = (cy + (r - (len(lines) - 1) / 2) * px * 1.5) * scale
        for i, w in line:
            a = 1 if reveal is None else float(np.clip(reveal - i, 0, 1))
            d.text((x, y), w, font=f, fill=int(255 * a), anchor="lm")
            x += f.getlength(w + " ")
    img += (np.asarray(im, np.float32) / 255 * alpha)[..., None] * np.float32(rgb)


CODE_TOP, CODE_PX, CODE_LINE = 1345, 21, 33      # where the code panel starts, letter size, line height


@lru_cache(maxsize=2)
def code_strip(items, theme, scale):
    """The real code behind the video, drawn once as a tall colored image."""
    o = dict(items)
    deep, main, light, accent = (np.array(c) for c in THEMES[theme])
    head = "SETTINGS = dict(\n" + "".join(f"    {k}={o[k]!r},\n" for k in ("shape", "message", "opening", "theme", "seconds")) + ")\n"
    parts = [rigid, paper, crane_pose] if o["shape"] == "crane" else [Vinyl.frame]
    src = head + "\n\n" + "\n\n".join(inspect.cleandoc("\n" + inspect.getsource(f)) + "\n" for f in parts)
    lines, f, cw = src.split("\n"), font(int(CODE_PX * scale)), font(int(CODE_PX * scale)).getlength("0")
    im = Image.new("RGB", (int(W * scale) // 2 * 2, int(CODE_LINE * scale * (len(lines) + 1))))
    d, left = ImageDraw.Draw(im), 118 * scale
    for i in range(len(lines)):
        d.text((92 * scale, (i + .5) * CODE_LINE * scale), str(i + 1), font=f, fill=tuple(int(c) for c in lerp(deep, main, .35)), anchor="rm")
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if not tok.string.strip():
            continue
        c = (lerp(deep, main, .55) if tok.type == tokenize.COMMENT or tok.string.startswith('"""') else
             light if tok.type == tokenize.STRING else accent if keyword.iskeyword(tok.string) else
             lerp(main, light, .55) if tok.type == tokenize.NUMBER else lerp(main, light, .2) if tok.type == tokenize.NAME else main * .8)
        for j, part in enumerate(tok.string.split("\n")):
            x = left + (tok.start[1] if j == 0 else 0) * cw
            d.text((x, (tok.start[0] - .5 + j) * CODE_LINE * scale), part, font=f, fill=tuple(int(v) for v in c), anchor="lm")
    return np.asarray(im, np.float32) / 255


def code_panel(img, t, o, scale):
    keys = ("shape", "message", "opening", "theme", "seconds")
    strip = code_strip(tuple((k, o[k]) for k in keys), o["theme"], scale)
    h, w = img.shape[:2]
    top = int(CODE_TOP * scale)
    n = h - top
    start = (t * 92 - 40) * scale                    # scroll speed in pixels per second
    view = cv2.warpAffine(strip, np.float32([[1, 0, 0], [0, 1, -start]]), (w, n), flags=cv2.INTER_LINEAR)
    y, x = np.arange(n) / n, np.arange(w) / w
    fade = np.clip(y / .16, 0, 1) * np.clip((1 - y) / .3, 0, 1)
    bright = .50 + .55 * np.exp(-((y - .3) / .09) ** 2)       # a soft reading light on the current lines
    img[top:] += view * (fade * bright)[:, None, None].astype(np.float32) * np.clip((.985 - x) / .12, 0, 1)[None, :, None].astype(np.float32)


def render(t, o, scene, scale=1.):
    w, h = int(W * scale) // 2 * 2, int(H * scale) // 2 * 2
    deep, main, light, accent = (np.float32(c) / 255 for c in THEMES[o["theme"]])
    img = np.zeros((h, w, 3), np.float32)
    p, q, size, val, acc, cam, _ = scene.frame(t, o)

    # camera
    fov, el, at = .5, cam["el"], np.array(cam["at"], float)
    foc = h / 2 / np.tan(fov / 2)
    # while the opening line shows, the paper sits lower so the line clears Instagram's top bar
    low = 1 - ease((t - 2.9) / 1.4) if o["code"] and o["opening"] and o["shape"] == "crane" else 0.
    dist = cam["wide"] * (1 + .08 * low) * foc / (w / 2)
    eye = at + dist * np.array([0, np.sin(el), np.cos(el)])
    fz = (eye - at) / dist
    fx = np.array([1., 0, 0]); fy = np.cross(fz, fx)
    mid = .375 + .043 * low if o["code"] else .47        # the object sits higher when the code panel is on
    def project(P):
        d = P - eye
        z = -(d @ fz)
        return w / 2 + (d @ fx) / z * foc, h * mid - (d @ fy) / z * foc, z
    x, y, z = project(p)
    x2, y2, _ = project(q)
    ang = np.degrees(np.arctan2(y2 - y, x2 - x))

    # appear with a flash, leave by drifting up
    age = t - scene.birth
    live = np.clip(age / .3, 0, 1)
    flash = np.exp(-np.clip(age, 0, 9) * 4.5) * (age > 0)
    gone = np.clip((t - scene.death) / scene.vanish, 0, 1)
    y = y - gone ** 2 * scene.rise * scale * scene.seed
    if scene.vanish > .5:
        x = x + gone ** 1.5 * 45 * scale * np.sin(scene.seed * 40 + t * 1.6)
        flash = flash + .45 * np.sin(np.pi * np.clip(gone * 2.5, 0, 1))      # a small spark as each letter lets go
    alpha = live * (1 - gone)
    if o["code"]:      # keep the opening line and the code panel readable
        alpha = alpha * np.clip((y / scale - 205 - 133 * low) / (50 - 20 * low), 0, 1) * np.clip((1285 - y / scale) / 45, 0, 1)

    # hide letters that sit behind a nearer surface
    c = max(4, int(9 * scale))
    gw, gh = w // c + 3, h // c + 3
    cx, cy = np.clip((x / c).astype(int) + 1, 0, gw - 1), np.clip((y / c).astype(int) + 1, 0, gh - 1)
    zb = np.full(gw * gh, 99., np.float32)
    vis = alpha > .5
    np.minimum.at(zb, (cy * gw + cx)[vis], z[vis].astype(np.float32))
    zb = cv2.erode(zb.reshape(gh, gw), np.ones((3, 3), np.uint8))
    alpha = alpha * np.where(z > zb[cy, cx] + .085, .07, 1.)

    v = np.clip(val, 0, 1.6)[:, None].astype(np.float32)
    col = np.where(v < .6, lerp(deep, main, v / .6), lerp(main, light, np.clip((v - .6) / .75, 0, 1))) * (.25 + .95 * v)
    ac = np.clip(acc, 0, 1)[:, None].astype(np.float32)
    col = lerp(col, accent * (.35 + .9 * v), ac)
    col = (col + light * (flash * .9)[:, None]) * alpha[:, None]
    px = np.clip(np.round(size * foc / z * 1.12), 5, 64).astype(int)
    on = (alpha > .01) & (x > -40) & (x < w + 40) & (y > -40) & (y < h + 40)
    i = np.flatnonzero(on)
    splat(img, x[i], y[i], px[i], np.round(ang[i] / 360 * ANGLES).astype(int) % ANGLES, [scene.chars[j] for j in i], col[i].astype(np.float32))

    # a few loose letters drifting far behind
    rng = np.random.default_rng(5)
    m = 46
    dx, dy, sp, sz = rng.random(m), rng.random(m), .012 + .02 * rng.random(m), rng.integers(9, 19, m)
    ex = (dx + .012 * np.sin(t * .7 + dx * 40)) * w
    ey = ((dy - t * sp) % 1) * h
    tw = (.22 + .3 * rng.random(m)) * (.6 + .4 * np.sin(t * 1.3 + dy * 30)) * np.sin(np.pi * np.clip(ey / h, 0, 1))
    if o["code"]:
        tw = tw * np.clip((CODE_TOP * scale - 40 * scale - ey) / (120 * scale), 0, 1)      # keep them off the code
    pool = [ch for ch in o["message"] if ch != " "] or ["*"]
    splat(img, ex, ey, np.maximum(5, (sz * scale).astype(int)), (dx * ANGLES + t * 2).astype(int) % ANGLES,
          [pool[j % len(pool)] for j in range(m)], (main * tw[:, None]).astype(np.float32))

    # words
    T = o["seconds"]
    out = 1 - ease((t - T + scene.text_out[0]) / scene.text_out[1])
    hook = 1 if o["shape"] == "crane" else ease((t - .1) / .4)     # the crane's line is there from the first frame
    words(img, o["opening"], (305 if o["shape"] == "crane" else 165) if o["code"] else 250, 38 if o["shape"] != "crane" else 46, light * .8, hook * (1 - ease((t - (3.1 if o["shape"] == "crane" else 3.4)) / .7)), scale)
    n = len(o["message"].split())
    start, span = (6.2, min(1.7, n * .28)) if o["shape"] == "crane" else (4.8, min(3.4, n * .42))
    size_px = 50 if len(o["message"]) < 60 else 40 if len(o["message"]) < 110 else 33
    words(img, o["message"], 1165 if o["code"] else 1475, size_px, light, out, scale, reveal=(t - start) / span * n)
    if o["sender"]:
        words(img, "- " + o["sender"], 1262 if o["code"] else 1640, 36, accent, out * ease((t - start - span - .2) / .5), scale)
    words(img, o["handle"], 1318 if o["code"] else 1800, 24, main * .55, .8 if not o["code"] else 1.2, scale)
    if o["code"]:
        code_panel(img, t, o, scale)

    # glow: several blurs added on top of the sharp letters
    glow = np.zeros_like(img)
    small = cv2.resize(np.minimum(img, 2.5), (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    for sig, amt in ((1.6, .60), (5, .55), (16, .55), (48, .62)):
        glow += amt * cv2.resize(cv2.GaussianBlur(small, (0, 0), sig * scale), (w, h), interpolation=cv2.INTER_LINEAR)
    img = 1 - np.exp(-1.35 * (img * 1.15 + glow * (scene.glow(t) + .12 * np.sin(t * 2.4))))
    noise = np.random.default_rng(int(t * 1000)).random((h, w, 1), np.float32) - .5   # hides banding in dark gradients
    return (np.clip(img * 255 + noise, 0, 255)).astype(np.uint8)


# ───────────────────────────── command line ─────────────────────────────
_job = {}


def _init(o, scale):
    cv2.setNumThreads(1)
    _job.update(o=o, scale=scale, scene=SHAPES[o["shape"]](o, np.random.default_rng(7)))


def _work(i):
    return render(i / FPS, _job["o"], _job["scene"], _job["scale"]).tobytes()


def ask(o):
    print("\nPress Enter to keep the value in [brackets].\n")
    for key, label, options in (("shape", "Shape", list(SHAPES)), ("message", "Your message", None), ("to", "Who is it for", None),
                                ("sender", "Signed by", None), ("opening", "Opening line", None), ("theme", "Color", list(THEMES))):
        if key == "to" and o["shape"] != "vinyl":
            continue        # only the record has a name label
        while True:
            a = input(f"{label}{' (' + ', '.join(options) + ')' if options else ''} [{o[key]}]: ").strip()
            if not a:
                break
            if not options or a.lower() in options:
                o[key] = a.lower() if options else a
                break
            print("  Please pick one of:", ", ".join(options))
    return o


def main():
    ap = argparse.ArgumentParser(description="Turn a message into a glowing 3D object made of its own letters.")
    ap.add_argument("--shape", choices=SHAPES); ap.add_argument("--theme", choices=THEMES)
    for k, h_ in (("message", "the text everything is made of"), ("to", "name on the record label"), ("sender", "signature"),
                  ("opening", "line at the top"), ("handle", "small text at the bottom"), ("out", "output file")):
        ap.add_argument("--" + k, help=h_)
    ap.add_argument("--seconds", type=float, help="length, 11 or more")
    ap.add_argument("--no-code", dest="code", action="store_false", default=None, help="hide the scrolling code")
    ap.add_argument("--draft", action="store_true", help="half size, much faster")
    ap.add_argument("--still", type=float, metavar="T", help="save one picture at T seconds instead of a video")
    ap.add_argument("--yes", action="store_true", help="do not ask questions")
    a = vars(ap.parse_args())
    given = {k: v for k, v in a.items() if k in SETTINGS and v is not None}
    o = {**SETTINGS, **given}
    if not given and not a["yes"] and a["still"] is None and sys.stdin.isatty():
        o = ask(o)
    for k in ("message", "to", "sender", "opening", "handle"):
        o[k] = clean(o[k])
    if not o["message"]:
        sys.exit("The message needs at least one letter (emoji cannot be drawn).")
    if len(o["message"]) > 180:
        sys.exit(f"Please keep the message under 180 characters (yours is {len(o['message'])}).")
    if o["seconds"] < 11:
        sys.exit("The animation needs at least 11 seconds.")
    scale = .5 if a["draft"] else 1.
    if a["still"] is not None:
        _init(o, scale)
        name = o["out"] or f"{o['shape']}-{o['theme']}.png"
        cv2.imwrite(name, render(a["still"], o, _job["scene"], scale)[..., ::-1])
        return print("Saved", name)
    name, n = o["out"] or f"{o['shape']}-{o['theme']}.mp4", int(o["seconds"] * FPS)
    w, h = int(W * scale) // 2 * 2, int(H * scale) // 2 * 2
    ff = None
    if shutil.which("ffmpeg"):
        ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(FPS),
                               "-i", "-", "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-crf", "16", "-preset", "slow",
                               "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                               "-movflags", "+faststart", name], stdin=subprocess.PIPE)
    else:
        vw = cv2.VideoWriter(name, cv2.VideoWriter_fourcc(*"mp4v"), FPS, (w, h))
    t0 = time.time()
    with Pool(max(1, min(8, (os.cpu_count() or 2) - 1)), _init, (o, scale)) as pool:
        for i, b in enumerate(pool.imap(_work, range(n), chunksize=2)):
            if ff:
                ff.stdin.write(b)
            else:
                vw.write(np.frombuffer(b, np.uint8).reshape(h, w, 3)[..., ::-1])
            print(f"\rRendering {100 * (i + 1) // n}%", end="", flush=True)
    if ff:
        ff.stdin.close()
        if ff.wait():
            sys.exit("\nffmpeg could not write the video.")
    else:
        vw.release()
    print(f"\rSaved {name} ({o['seconds']:g}s, rendered in {time.time() - t0:.0f}s)")


if __name__ == "__main__":
    main()
