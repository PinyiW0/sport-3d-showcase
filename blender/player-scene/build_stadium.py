# 程式生成球場（POC）
# 用法：blender -b --python blender/player-scene/build_stadium.py -- <輸出.glb> [預覽圖前綴]
# 座標與 BPE 相同：原點＝本壘板尖端、+x 一壘側、+y 投手方向、+z 向上，單位公尺。
# 匯出 glTF（Y-up）後在 three.js 裡：投手方向 −Z、一壘側 +X。
# 尺寸為 MLB 規格的預設值，尚未對龍潭球場實測；要改就改下面的參數。
import numpy as np
import bpy, bmesh, sys, math
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = argv[0]
PREVIEW = argv[1] if len(argv) > 1 else None

BASE = 27.43            # 壘間距
RUBBER = 18.44          # 投手板前緣到本壘板尖端
MOUND_R = 2.74          # 投手丘半徑
MOUND_H = 0.254         # 投手丘高度
MOUND_CY = 17.983       # 投手丘中心：投手板前緣往本壘 18 吋（59 呎）
# 丘頂平台：寬 5 呎、深 34 吋，從投手板前 6 吋到板後 22 吋。以上與 pitcherPlacement.ts 的 MOUND 一致
MOUND_TOP = (0.762, 18.29, 19.15)

def mound_height(x, y):
    """平台外沿「離平台最近的方向」直線降到圓邊；正前方剛好是規則的每呎降 1 吋"""
    qx = max(-MOUND_TOP[0], min(MOUND_TOP[0], x))
    qy = max(MOUND_TOP[1], min(MOUND_TOP[2], y))
    dx, dy = x - qx, y - qy
    dist = math.hypot(dx, dy)
    if dist < 1e-9:
        return MOUND_H
    ux, uy = dx / dist, dy / dist
    cx, cy_ = qx, qy - MOUND_CY
    b = cx * ux + cy_ * uy
    reach = -b + math.sqrt(b * b - (cx * cx + cy_ * cy_ - MOUND_R ** 2))
    return max(0.0, MOUND_H * (1 - dist / reach))
INFIELD_R = 28.96       # 內野紅土弧半徑（以投手板為圓心）
HOME_R = 3.96           # 本壘紅土圓半徑
FENCE_R = 122.0         # 本壘到中外野全壘打牆
# 全壘打牆的形狀照專案既有的落點圖（landing-field-chart/core/fieldChart.ts）：
# 圓心 (0, 44.912)、半徑 77.088 的弧；邊線 102 m、中外野 122 m
ARC_CY = 44.912
ARC_R = 77.088
FOUL_X = 72.125
ARC_A0 = math.atan2(FOUL_X - ARC_CY, FOUL_X)
ARC_A1 = math.pi - ARC_A0
FENCE_H = 3.2
TRACK_W = 5.0           # 警戒區寬度
SIDE_OFF = 16.0         # 邊線到界外側牆的距離
BACK_R = 17.0           # 本壘到後擋牆

bpy.ops.wm.read_factory_settings(use_empty=True)
col = bpy.context.scene.collection


def mat(name, rgb, rough=0.95):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    return m


M = {
    'grass_a': mat('M_GrassA', (0.135, 0.37, 0.10)),
    'grass_b': mat('M_GrassB', (0.175, 0.44, 0.125)),
    'dirt_dark': mat('M_DirtDark', (0.36, 0.20, 0.12)),
    'apron': mat('M_Apron', (0.10, 0.28, 0.09)),
    'dirt': mat('M_Dirt', (0.50, 0.29, 0.17)),
    'line': mat('M_Line', (0.95, 0.95, 0.95), 0.8),
    'base': mat('M_Base', (0.97, 0.97, 0.97), 0.7),
    'wall': mat('M_Wall', (0.03, 0.06, 0.15), 0.8),
    'pad': mat('M_WallTop', (0.82, 0.84, 0.88), 0.7),
    'seat': mat('M_Seat', (0.10, 0.20, 0.42), 0.9),
    'aisle': mat('M_Aisle', (0.50, 0.52, 0.56), 0.9),
    'concrete': mat('M_Concrete', (0.55, 0.56, 0.58), 0.9),
    'board': mat('M_Board', (0.03, 0.04, 0.05), 0.5),
    'screen': mat('M_Screen', (0.02, 0.03, 0.06), 0.25),
    'pole': mat('M_Pole', (0.95, 0.80, 0.05), 0.6),
    'steel': mat('M_Steel', (0.30, 0.31, 0.33), 0.6),
    'lamp': mat('M_Lamp', (0.95, 0.95, 0.88), 0.3),
    'plate_edge': mat('M_PlateEdge', (0.05, 0.05, 0.06), 0.6),
    'dark': mat('M_Dark', (0.025, 0.03, 0.04), 0.95),
    'fascia': mat('M_Fascia', (0.05, 0.09, 0.20), 0.6),
    'ledstrip': mat('M_LedStrip', (0.92, 0.95, 1.0), 0.4),
    'glass': mat('M_Glass', (0.10, 0.14, 0.20), 0.15),
    'roof': mat('M_Roof', (0.42, 0.44, 0.47), 0.7),
    'rail': mat('M_Rail', (0.85, 0.86, 0.88), 0.5),
    'dugout': mat('M_Dugout', (0.03, 0.04, 0.05), 0.9),
    'plaza': mat('M_Plaza', (0.055, 0.06, 0.07), 0.9),
    'building': mat('M_Building', (0.10, 0.12, 0.17), 0.8),
}


TILE = 8.0              # 地面貼圖一格代表幾公尺


def tile_noise(n, seed, blur):
    """可無縫平鋪的雜訊（頻域濾波，天生週期性），回傳 0..1"""
    rng = np.random.default_rng(seed)
    k = np.fft.fft2(rng.normal(0, 1, (n, n)))
    fx = np.fft.fftfreq(n)[None, :]
    fy = np.fft.fftfreq(n)[:, None]
    a = np.real(np.fft.ifft2(k * np.exp(-(fx ** 2 + fy ** 2) * blur)))
    return (a - a.min()) / (a.max() - a.min())


def to_image(name, rgb):
    h, w = rgb.shape[:2]
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.ones((h, w, 1))], -1).astype(np.float32)
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.pixels = rgba[::-1].ravel()
    img.pack()
    return img


def ground_tex(name, rgb, seed, streak=0.0, blotch=0.0):
    """草皮或紅土：細顆粒 + 大塊深淺變化；streak 是耙土／割草方向的細紋強度"""
    n = 512
    fine = tile_noise(n, seed, 40)
    mid = tile_noise(n, seed + 1, 900)
    big = tile_noise(n, seed + 2, 9000)
    v = 0.78 + 0.26 * fine + 0.16 * (mid - 0.5) + 0.14 * (big - 0.5)
    if streak:
        v = v + streak * (tile_noise(n, seed + 3, 60) - 0.5) * np.sin(np.arange(n) * 2 * np.pi * 32 / n)[None, :]
    if blotch:
        # 被踩過、灑過水的深色斑塊：兩種尺寸的雜訊取高處
        b1 = np.clip((tile_noise(n, seed + 7, 2500) - 0.55) * 5, 0, 1)
        b2 = np.clip((tile_noise(n, seed + 8, 400) - 0.62) * 6, 0, 1)
        v = v * (1 - blotch * np.maximum(b1, b2 * 0.7))
    base = np.array(rgb) ** (1 / 2.2)                    # 貼圖存 sRGB
    return to_image(name, base[None, None, :] * v[:, :, None])


SEAT_W = 0.55           # 一張椅子占的寬度
SEAT_TILE = 16          # 貼圖一格有幾排、幾張椅子


def seat_tex(name, seat_rgb):
    """空椅子：同一種深藍，圓角椅背、椅子之間留深色縫。不加亂數深淺，遠看才不會像馬賽克"""
    cell = 32
    n = SEAT_TILE * cell
    navy = np.array(seat_rgb) ** (1 / 2.2)
    tile = np.zeros((cell, cell, 3))
    half = cell // 2
    tile[:half] = np.array([0.36, 0.38, 0.42])           # 踏面：水泥
    tile[half:] = navy * 0.45                            # 立面：椅背後面的暗處
    tile[half - 8:half, 3:cell - 3] = navy * 1.12        # 椅面
    tile[half:half + 13, 3:cell - 3] = navy              # 椅背
    for dy, inset in ((12, 6), (11, 5), (10, 4)):        # 椅背上緣的圓角
        tile[half + dy, 3:inset] = tile[half + dy, cell - inset:cell - 3] = navy * 0.45
    tile[half + 11:half + 13, 6:cell - 6] = navy * 1.25  # 椅背上緣受光
    return to_image(name, np.clip(np.tile(tile, (SEAT_TILE, SEAT_TILE, 1)), 0, 1))


def wall_tex(name, rgb):
    """護牆：每隔一段有一條軟墊接縫"""
    n = 256
    v = 0.92 + 0.12 * tile_noise(n, 5, 300)
    v[:, :3] *= 0.6
    v[:, n // 2:n // 2 + 3] *= 0.6
    v[:4, :] *= 0.75
    return to_image(name, (np.array(rgb) ** (1 / 2.2))[None, None, :] * v[:, :, None])


def attach(key, img):
    m = M[key]
    nt = m.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    b = nt.nodes.get('Principled BSDF')
    nt.links.new(tex.outputs['Color'], b.inputs['Base Color'])


attach('grass_a', ground_tex('T_GrassA', (0.135, 0.37, 0.10), 11, 0.10))
attach('grass_b', ground_tex('T_GrassB', (0.175, 0.44, 0.125), 21, 0.10))
attach('dirt_dark', ground_tex('T_DirtDark', (0.36, 0.20, 0.12), 43, 0.18, blotch=0.12))
attach('apron', ground_tex('T_Apron', (0.10, 0.28, 0.09), 31))
attach('dirt', ground_tex('T_Dirt', (0.50, 0.29, 0.17), 41, 0.14, blotch=0.10))
attach('seat', seat_tex('T_Seat', (0.10, 0.20, 0.42)))
attach('wall', wall_tex('T_Wall', (0.03, 0.06, 0.15)))


class Builder:
    """把同一個物件的面依材質累積起來，最後一次寫成網格。"""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []
        self.uv = self.bm.loops.layers.uv.new('UVMap')

    def _mi(self, key):
        if key not in self.mats:
            self.mats.append(key)
        return self.mats.index(key)

    def poly(self, pts, key, uvs=None):
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        f.material_index = self._mi(key)
        f.normal_update()
        n = f.normal
        for i, lp in enumerate(f.loops):
            if uvs:
                lp[self.uv].uv = uvs[i]
                continue
            # 沒指定就用世界座標投影：水平面用 xy，立面用「沿牆方向, z」
            x, y, z = lp.vert.co
            if abs(n.z) >= max(abs(n.x), abs(n.y)):
                lp[self.uv].uv = (x / TILE, y / TILE)
            elif abs(n.x) > abs(n.y):
                lp[self.uv].uv = (y / 4.0, z / 3.2)
            else:
                lp[self.uv].uv = (x / 4.0, z / 3.2)
        return f

    def box(self, c, size, key, rot_z=0.0):
        hx, hy, hz = size[0] / 2, size[1] / 2, size[2] / 2
        cs, sn = math.cos(rot_z), math.sin(rot_z)
        def P(x, y, z):
            return (c[0] + x * cs - y * sn, c[1] + x * sn + y * cs, c[2] + z)
        v = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz),
             P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)]
        for idx in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            self.poly([v[i] for i in idx], key)

    def finish(self):
        bmesh.ops.triangulate(self.bm, faces=[f for f in self.bm.faces if len(f.verts) > 4])
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.mats:
            me.materials.append(M[k])
        ob = bpy.data.objects.new(self.name, me)
        col.objects.link(ob)
        return ob


def arc(cx, cy, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cy + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


def clipped_disc(b, cx, cy, r, z, key, margin=None, seg=64):
    """圓盤；margin 不為 None 時只保留界內（y >= |x| - margin）的部分。"""
    tmp = bmesh.new()
    bmesh.ops.create_circle(tmp, cap_ends=True, segments=seg, radius=r)
    for v in tmp.verts:
        v.co.x += cx
        v.co.y += cy
    if margin is not None:
        for nx in (1, -1):
            n = Vector((nx, -1, 0)).normalized()   # 保留 n·p <= margin/√2 的一側
            geom = tmp.verts[:] + tmp.edges[:] + tmp.faces[:]
            bmesh.ops.bisect_plane(tmp, geom=geom, plane_co=n * (margin / math.sqrt(2)), plane_no=n, clear_outer=True)
    for f in tmp.faces:
        b.poly([(v.co.x, v.co.y, z) for v in f.verts], key)
    tmp.free()


# ---------- 場地 ----------
field = Builder('Field')
A0, A1 = math.radians(45), math.radians(135)

# 外圍地面（界外與場外）
# 俯視拉到最高時四周也要有地面
field.poly([(-420, -300, -0.02), (420, -300, -0.02), (420, 400, -0.02), (-420, 400, -0.02)], 'apron')

# 界內草皮：沿一壘線與三壘線兩個方向割草，交錯成菱形格（u 沿一壘線、v 沿三壘線）
S2 = math.sqrt(2)
def uv_xy(u, v):
    return ((u - v) / S2, (u + v) / S2)

def grass_cells(band, u0, u1, v0, v1, z, inside=None):
    nu, nv = int(math.ceil((u1 - u0) / band)), int(math.ceil((v1 - v0) / band))
    for a in range(nu):
        for b in range(nv):
            ua, ub = u0 + a * band, min(u0 + (a + 1) * band, u1)
            va, vb = v0 + b * band, min(v0 + (b + 1) * band, v1)
            corners = [uv_xy(ua, va), uv_xy(ub, va), uv_xy(ub, vb), uv_xy(ua, vb)]
            if inside and not any(inside(x, y) for x, y in corners):
                continue
            field.poly([(x, y, z) for x, y in corners], 'grass_a' if (a + b) % 2 == 0 else 'grass_b')

# 超出全壘打牆的格子會被牆與看台蓋住，所以只要有一個角在牆內就畫
grass_cells(3.0, 0.0, 3.0 * 58, 0.0, 3.0 * 58, 0.0,
            lambda x, y: x * x + (y - ARC_CY) ** 2 < (ARC_R + 0.3) ** 2 or y < ARC_CY)

# 警戒區（蓋住條紋在弧線邊緣的鋸齒）
inner = arc(0, ARC_CY, ARC_R - TRACK_W, ARC_A0, ARC_A1, 48)
outer = arc(0, ARC_CY, ARC_R + 0.3, ARC_A0, ARC_A1, 48)
for k in range(48):
    field.poly([(*inner[k], 0.01), (*outer[k], 0.01), (*outer[k + 1], 0.01), (*inner[k + 1], 0.01)], 'dirt')

# 內野紅土弧、內野草皮、本壘紅土圓
clipped_disc(field, 0, RUBBER, INFIELD_R, 0.012, 'dirt', margin=2.6, seg=240)
d = BASE / math.sqrt(2)
inset = 2.2
# 內野草皮：同樣的菱形格，格子小一點
grass_cells(1.9, inset, BASE - inset * 0.72, inset, BASE - inset * 0.72, 0.02)
clipped_disc(field, 0, 0, HOME_R, 0.025, 'dirt')
# 本壘周圍被踩得比較深色的紅土
clipped_disc(field, 0, 0.3, 2.5, 0.031, 'dirt_dark', seg=72)
# 壘包周圍的紅土
for bx, by in ((d, d), (-d, d), (0, 2 * d)):
    clipped_disc(field, bx, by, 2.4, 0.026, 'dirt', seg=64)

# 投手丘
seg, rings = 64, 18
def mound_point(k, r):
    a = 2 * math.pi * (k % seg) / seg
    x, y = MOUND_R * r / rings * math.cos(a), MOUND_CY + MOUND_R * r / rings * math.sin(a)
    return (x, y, max(mound_height(x, y), 0.034))   # 邊緣要高過草皮（0.02），不然會烘出一圈黑邊
for r in range(rings):
    for k in range(seg):
        inner_pts = [mound_point(k, r), mound_point(k + 1, r)] if r else [mound_point(0, 0)]
        field.poly([mound_point(k, r + 1), mound_point(k + 1, r + 1), *reversed(inner_pts)], 'dirt')

# 邊線
def strip(p0, p1, w, z, key):
    a = Vector(p0); c = Vector(p1)
    n = Vector((-(c - a).y, (c - a).x)).normalized() * (w / 2)
    field.poly([(a.x - n.x, a.y - n.y, z), (a.x + n.x, a.y + n.y, z), (c.x + n.x, c.y + n.y, z), (c.x - n.x, c.y - n.y, z)], key)

fl = FOUL_X
# 打擊區照美國職棒規則：寬 4 呎、長 6 呎，內緣離本壘板 6 吋，前後以本壘板中心對齊（尺寸算到白線外緣）
BOX_IN, BOX_OUT, BOX_BACK, BOX_FRONT = 0.368, 1.588, -0.699, 1.130
LW = 0.10                                                # 白線寬 10 cm，畫在框內
# 邊線一路接到打擊區前緣的白線，中間不留缺口；打擊區裡面不畫
for sx in (1, -1):
    strip((sx * (BOX_FRONT - LW / 2), BOX_FRONT - LW / 2), (sx * fl, fl), 0.12, 0.04, 'line')

PLATE_W = 0.4318
for sx in (1, -1):
    x0 = sx * (BOX_IN + LW / 2)
    x1 = sx * (BOX_OUT - LW / 2)
    ya, yb = BOX_BACK + LW / 2, BOX_FRONT - LW / 2
    for p, q in (((x0 - sx * LW / 2, ya), (x1 + sx * LW / 2, ya)), ((x1, ya), (x1, yb)),
                 ((x1 + sx * LW / 2, yb), (x0 - sx * LW / 2, yb)), ((x0, yb), (x0, ya))):
        strip(p, q, LW, 0.04, 'line')
# 捕手區：寬 43 吋、從本壘板尖端往後 8 呎；兩側從打擊區後緣開始
for p, q in (((-0.496, BOX_BACK), (-0.496, -2.438)), ((0.496, BOX_BACK), (0.496, -2.438)), ((-0.496, -2.388), (0.496, -2.388))):
    strip(p, q, 0.10, 0.04, 'line')

# 本壘板（五邊形，尖端在原點）
hw = PLATE_W / 2
# 立體：白色頂面往內縮，四周是黑色斜邊（真的本壘板是白橡膠加黑色斜邊）
plate_out = [Vector((0, 0)), Vector((hw, 0.2159)), Vector((hw, 0.4318)), Vector((-hw, 0.4318)), Vector((-hw, 0.2159))]
plate_c = Vector((0, 0.26))
plate_in = [plate_c + (v - plate_c) * (1 - 0.035 / (v - plate_c).length) for v in plate_out]
Z_OUT, Z_TOP = 0.036, 0.066
field.poly([(v.x, v.y, Z_TOP) for v in plate_in], 'base')
for k in range(5):
    a_, b_ = plate_out[k], plate_out[(k + 1) % 5]
    ai, bi = plate_in[k], plate_in[(k + 1) % 5]
    field.poly([(a_.x, a_.y, Z_OUT), (b_.x, b_.y, Z_OUT), (bi.x, bi.y, Z_TOP), (ai.x, ai.y, Z_TOP)], 'plate_edge')
# 投手板
field.box((0, RUBBER + 0.076, MOUND_H + 0.02), (0.61, 0.152, 0.04), 'base')
# 壘包 18 吋見方（一、三壘整個在界內，外角對齊壘線交點；二壘中心在交點）
bs = 0.457
field.box((d - bs / math.sqrt(2), d, 0.06), (bs, bs, 0.09), 'base', math.radians(45))
field.box((-(d - bs / math.sqrt(2)), d, 0.06), (bs, bs, 0.09), 'base', math.radians(45))
field.box((0, 2 * d, 0.06), (bs, bs, 0.09), 'base', math.radians(45))
field_obj = field.finish()

# ---------- 牆與看台 ----------
st = Builder('Stadium')

def wall_seg(p0, p1, h, key, z0=0.0, thick=0.5):
    a = Vector(p0); c = Vector(p1)
    mid = (a + c) / 2
    L = (c - a).length
    st.box((mid.x, mid.y, z0 + h / 2), (L, thick, h), key, math.atan2((c - a).y, (c - a).x))

def ramp_seg(p0, p1, h, key, zs, thick=0.5):
    """跟 wall_seg 一樣是一段橫條，但兩端高度可以不同：轉角處才會斜斜接上去，不會一格一格"""
    a, c = Vector(p0), Vector(p1)
    n = Vector(((c - a).y, -(c - a).x)).normalized() * (thick / 2)
    ring = [[(*(q + n), z), (*(q - n), z), (*(q - n), z + h), (*(q + n), z + h)] for q, z in ((a, zs[0]), (c, zs[1]))]
    for i in range(4):
        j = (i + 1) % 4
        st.poly([ring[0][i], ring[0][j], ring[1][j], ring[1][i]], key)

SEATS = []              # 立體椅子：x、y、踏面高、面向的角度、分組
AISLE_W = 1.1
AISLE_GAP = 11.0        # 每隔幾公尺一條走道

def aisle_step(a, b, side, z0, z1):
    """走道的一階：踏面後半再墊高半階，像真的看台樓梯。蓋在座位貼圖上面一點點"""
    h = side * (AISLE_W / 2)
    m = a.lerp(b, 0.5)
    f = (a - b).normalized() * 0.03
    zm = (z0 + z1) / 2
    for p, q, zp, zq in ((a, m, z0 + 0.03, z0 + 0.03), (m, m, z0 + 0.03, zm), (m, b + f, zm, zm), (b + f, b + f, zm, z1 + 0.03)):
        st.poly([(*(p - h), zp), (*(p + h), zp), (*(q + h), zq), (*(q - h), zq)], 'aisle')

def stand_seg(p0, p1, q0, q1, z_in, z_out, rows, runs, aisle=None, chunk=None, front='concrete', z_base=(0.0, 0.0)):
    """一段階梯看台：內緣 p0→p1、外緣 q0→q1；z_in、z_out、z_base 是兩端各自的高度，轉角處高度可以漸變。
    每一排是一個踏面加一個立面，貼圖的一列對應一排座位，所以側看有真的階梯輪廓。
    runs 記每一排各自走了多遠，轉彎處內外排長度不同，椅子還是一樣寬。
    aisle 是走道在這一段的比例位置；chunk 不是 None 時，另外記下每張立體椅子的位置。"""
    P0, P1, Q0, Q1 = Vector(p0), Vector(p1), Vector(q0), Vector(q1)
    lift = lambda side, r: z_in[side] + (z_out[side] - z_in[side]) * r / rows
    for r in range(rows):
        t0, t1 = r / rows, (r + 1) / rows
        a0, a1 = P0.lerp(Q0, t0), P1.lerp(Q1, t0)
        b0, b1 = P0.lerp(Q0, t1), P1.lerp(Q1, t1)
        v0, v1 = (r % 16) / 16, (r % 16 + 1) / 16
        vm = (v0 + v1) / 2
        length = (b1 - b0).length
        u0, u1 = runs[r] / SEAT_W / SEAT_TILE, (runs[r] + length) / SEAT_W / SEAT_TILE
        # 踏面（椅面與腿）用貼圖格子的下半，立面（椅背與上半身）用上半
        st.poly([(*a0, lift(0, r)), (*a1, lift(1, r)), (*b1, lift(1, r)), (*b0, lift(0, r))], 'seat', uvs=[(u0, v0), (u1, v0), (u1, vm), (u0, vm)])
        st.poly([(*b0, lift(0, r)), (*b1, lift(1, r)), (*b1, lift(1, r + 1)), (*b0, lift(0, r + 1))], 'seat', uvs=[(u0, vm), (u1, vm), (u1, v1), (u0, v1)])
        side = (b1 - b0) / length
        if aisle is not None:
            aisle_step(a0.lerp(a1, aisle), b0.lerp(b1, aisle), side, *(lift(0, q) * (1 - aisle) + lift(1, q) * aisle for q in (r, r + 1)))
        if chunk is not None:
            back = Vector((-side.y, side.x))
            if back.dot(b0 - a0) < 0:
                back = -back
            i = math.ceil(runs[r] / SEAT_W - 0.5)
            while (i + 0.5) * SEAT_W < runs[r] + length:
                at = (i + 0.5) * SEAT_W - runs[r]
                i += 1
                if aisle is not None and abs(at - aisle * length) < (AISLE_W + SEAT_W) / 2:
                    continue
                c = a0.lerp(a1, at / length).lerp(b0.lerp(b1, at / length), 0.86)
                SEATS.append((c.x, c.y, lift(0, r) + (lift(1, r) - lift(0, r)) * at / length, math.atan2(-back.y, -back.x), chunk))
        runs[r] += length
    st.poly([(*p0, z_base[0]), (*p1, z_base[1]), (*p1, z_in[1]), (*p0, z_in[0])], front)
    # 後牆只到最後一排的椅面：再往上就和椅背同一個平面，遠看會一塊一塊閃白
    st.poly([(*q0, 0), (*q0, lift(0, rows - 1)), (*q1, lift(1, rows - 1)), (*q1, 0)], 'concrete')

# 全壘打牆（外野弧）
N = 40
fence = arc(0, ARC_CY, ARC_R, ARC_A0, ARC_A1, N)
for k in range(N):
    wall_seg(fence[k], fence[k + 1], FENCE_H, 'wall')
    wall_seg(fence[k], fence[k + 1], 0.18, 'pad', z0=FENCE_H, thick=0.6)

# 界外側牆：從全壘打牆兩端沿邊線外側退回本壘後方，再接後擋牆的弧
def side_path(sign):
    pts = []
    n = Vector((sign * 1, -1)).normalized()            # 邊線外側的法向
    end = Vector((sign * fl, fl))
    start = Vector((sign * 6.0, 6.0))
    for t in (1.0, 0.75, 0.5, 0.25, 0.0):
        p = start + (end - start) * t
        off = SIDE_OFF * (0.55 + 0.45 * (1 - t))        # 越靠近外野越貼近邊線
        pts.append((p + n * off))
    return pts

right = side_path(1)        # 一壘側：外野端 → 本壘端
left = side_path(-1)

# 看台是繞場一圈的連續碗形。沿著場邊牆取一串站點，每一站記：位置、看台往外長的方向、外野程度（0 內野、1 外野）。
# 方向從本壘後方 -90 度一路轉到中外野 90 度，不回頭，所以看台不會互相交叉，也不會在轉角斷開
corner = Vector((fl, fl))
along = (right[0] - right[-1]).normalized()
SIDE_N = math.atan2(-along.x, along.y)                                  # 邊線看台的方向：與側牆垂直
FAN = 10                                                                # 外野轉角分幾段轉過去
half = []
for a_ in np.linspace(-90, -25, 10):
    ang = math.radians(a_)
    half.append((Vector((math.cos(ang), math.sin(ang))) * (BACK_R + 1.5), min(ang, SIDE_N), 0.0))
for t in np.linspace(0, 1, 9):
    half.append((right[-1].lerp(right[0], t), SIDE_N, 0.0))
for t in np.linspace(0, 1, FAN + 1)[1:]:
    half.append((right[0].lerp(corner, t), SIDE_N + (ARC_A0 - SIDE_N) * t, t))
for x, ang in zip(arc(0, ARC_CY, ARC_R, ARC_A0, math.pi / 2, N // 2)[1:], np.linspace(ARC_A0, math.pi / 2, N // 2 + 1)[1:]):
    half.append((Vector(x), float(ang), 1.0))
stations = half + [(Vector((-p.x, p.y)), math.pi - a_, w) for p, a_, w in half[-2:0:-1]]

# 每層：（內緣距離、外緣距離、內緣高、外緣高、下緣高）內野版 → 外野版，與排數
TIERS = (
    ((1.0, 15.0, 1.6, 7.5, 0.0), (1.5, 16.0, FENCE_H + 0.5, 11.0, 0.0), 17),
    ((16.5, 25.0, 10.0, 15.0, 4.5), (18.0, 34.0, 13.0, 24.0, 8.0), 14),
    ((26.5, 41.0, 18.0, 28.0, 12.0), None, 17),
)

def spec(tier, w):
    lo, hi, _ = tier
    s_ = w * w * (3 - 2 * w)
    return lo if hi is None else tuple(a + (b - a) * s_ for a, b in zip(lo, hi))

def outward(station, dist):
    p, ang, _ = station
    return p + Vector((math.cos(ang), math.sin(ang))) * dist

def end_cap(station, tier):
    """看台的側面收尾，不然從側邊看得到裡面是空的"""
    o0, o1, z0, z1, _ = spec(tier, station[2])
    a, b = outward(station, o0), outward(station, o1)
    st.poly([(*a, 0), (*a, z0), (*b, z1 - (z1 - z0) / tier[2]), (*b, 0)], 'concrete')

def screen_gap(k):
    """中外野上層留給螢幕牆"""
    mid = (stations[k][0] + stations[(k + 1) % len(stations)][0]) / 2
    return stations[k][2] == 1.0 and 68 < math.degrees(math.atan2(mid.y - ARC_CY, mid.x)) < 112

def has_tier(k, ti):
    ends = (stations[k][2], stations[(k + 1) % len(stations)][2])
    return max(ends) == 0 if ti == 2 else not (ti == 1 and screen_gap(k))

run = 0.0                                                               # 沿看台走了多遠：決定走道的位置
runs = [[0.0] * tier[2] for tier in TIERS]                              # 每層每排各自走了多遠：椅子照這個接續
for k in range(len(stations)):
    s0, s1 = stations[k], stations[(k + 1) % len(stations)]
    p0, p1 = s0[0], s1[0]
    w = (s0[2] + s1[2]) / 2
    step = (outward(s1, 12) - outward(s0, 12)).length
    aisle = None
    nth = math.floor(run / AISLE_GAP) + 1
    if nth * AISLE_GAP <= run + step:
        aisle = (nth * AISLE_GAP - run) / step
        edge = 0.4 if step < 6 else 0.15                                # 不要卡在兩段的接縫上
        aisle = min(max(aisle, edge), 1 - edge)
    if w < 1:
        wall_seg(p0, p1, 1.4 + (FENCE_H - 1.4) * w, 'wall')
    for ti, tier in enumerate(TIERS):
        if not has_tier(k, ti):
            continue
        t0, t1 = spec(tier, s0[2]), spec(tier, s1[2])
        a0, a1 = outward(s0, t0[0]), outward(s1, t1[0])
        stand_seg(a0, a1, outward(s0, t0[1]), outward(s1, t1[1]), (t0[2], t1[2]), (t0[3], t1[3]),
                  tier[2], runs[ti], aisle, ti * 100 + k // 3 if w == 0 else None,
                  front='dark' if ti else 'concrete', z_base=(t0[4], t1[4]))
        z0 = (t0[2] + t1[2]) / 2
        if ti:
            # 上層前緣：深色橫帶（帶狀看板）與白色燈條，層與層之間是暗的通道
            FH = 1.5
            ramp_seg(a0, a1, FH, 'fascia', (t0[2] - FH, t1[2] - FH))
            ramp_seg(outward(s0, t0[0] - 0.3), outward(s1, t1[0] - 0.3), 0.14, 'ledstrip', (t0[2] - FH - 0.14, t1[2] - FH - 0.14), thick=0.1)
            if w == 0 or k % 3 == 0:
                c = outward(s0, t0[0] + 1.2)
                st.box((c.x, c.y, (t0[4] + z0 - FH) / 2), (0.45, 0.45, max(z0 - FH - t0[4], 0.1)), 'concrete')
        ramp_seg(a0, a1, 0.9, 'rail', (t0[2], t1[2]), thick=0.08)               # 每層前緣的欄杆
        if not has_tier(k - 1, ti):
            end_cap(s0, tier)
        if not has_tier((k + 1) % len(stations), ti):
            end_cap(s1, tier)
    if w == 0:
        # 一、二層之間的包廂玻璃帶
        g0, g1 = outward(s0, 15.6), outward(s1, 15.6)
        st.poly([(*g0, 7.6), (*g1, 7.6), (*g1, 8.4), (*g0, 8.4)], 'glass')
        # 最上層的遮棚與支柱
        r0, r1 = outward(s0, 31), outward(s1, 31)
        st.poly([(*r0, 33.5), (*r1, 33.5), (*outward(s1, 42.5), 31.0), (*outward(s0, 42.5), 31.0)], 'roof')
        wall_seg(r0, r1, 0.6, 'steel', z0=33.0, thick=0.4)
        pc = outward(s0, 42.0)
        st.box((pc.x, pc.y, 29.5), (0.5, 0.5, 4.0), 'steel')
    # 看台外圍的廣場：俯視時球場的外形才清楚
    st.poly([(*outward(s0, 14), 0.0), (*outward(s1, 14), 0.0), (*outward(s1, 56), 0.0), (*outward(s0, 56), 0.0)], 'plaza')
    run += step
outline = [s_[0] for s_ in stations if s_[2] == 0]
# 後擋網的框（本壘後方）
for k in range(len(outline) - 1):
    p0, p1 = outline[k], outline[k + 1]
    if p0.y < 0 and p1.y < 0:
        wall_seg(p0, p1, 0.12, 'steel', z0=7.0, thick=0.12)

# 休息區：一、三壘側牆上各一個（深色開口、屋簷、長椅）
for path in (right, left):
    a_, b_ = path[3], path[4]
    mid = (a_ + b_) / 2
    yaw = math.atan2((b_ - a_).y, (b_ - a_).x)
    out = mid.normalized()
    st.box((mid.x + out.x * 0.2, mid.y + out.y * 0.2, 1.0), (13.0, 1.0, 2.0), 'dugout', yaw)
    st.box((mid.x - out.x * 0.6, mid.y - out.y * 0.6, 2.15), (13.6, 2.6, 0.18), 'roof', yaw)
    st.box((mid.x - out.x * 0.1, mid.y - out.y * 0.1, 0.45), (11.5, 0.4, 0.08), 'rail', yaw)

# 場外的建築輪廓
for ang, r, w_, h_ in ((38, 205, 26, 46), (58, 215, 20, 62), (75, 225, 30, 40), (97, 230, 22, 70), (112, 220, 28, 52),
                       (128, 212, 18, 38), (146, 204, 24, 58)):
    bx, by = r * math.cos(math.radians(ang)), r * math.sin(math.radians(ang))
    st.box((bx, by, h_ / 2), (w_, w_ * 0.7, h_), 'building', math.radians(ang + 90))

# 界外標竿
for sx in (1, -1):
    st.box((sx * fl, fl, 9.0), (0.25, 0.25, 18.0), 'pole')

# 外野螢幕牆（中外野後方）：中央主螢幕，兩側各一組大小不一的素面板
SB_Y = FENCE_R + 24
st.box((0, SB_Y, 23.0), (30, 1.6, 18), 'board')
st.box((0, SB_Y - 0.85, 23.0), (29.3, 0.12, 17.3), 'screen')
WING = ((8.5, 28.0, 15, 7), (5.0, 21.5, 8, 5.4), (12.5, 21.5, 6.4, 5.4), (8.5, 15.8, 15, 5.2), (19.5, 26.0, 6.4, 11), (19.5, 17.0, 6.4, 6.4))
for side in (-1, 1):
    for (dx, cz, w_, h_) in WING:
        st.box((side * (15.6 + dx), SB_Y, cz), (w_, 1.6, h_), 'board')
    # 底板：擋住面板之間的縫，不然會透出後面的天空變成亮線
    st.box((side * (15.6 + 11.85), SB_Y + 0.6, 22.6), (21.4, 0.3, 17.4), 'dark')
    # 鋼架：立柱與背後的斜撐
    for dx in (1.0, 8.5, 16.0, 22.5):
        st.box((side * (15.6 + dx), SB_Y + 1.2, 16), (0.6, 0.6, 32), 'steel')
for sx in (-13, -5, 5, 13):
    st.box((sx, SB_Y + 1.2, 16), (0.8, 0.8, 32), 'steel')
st.box((0, SB_Y + 1.2, 32.4), (78, 0.6, 0.6), 'steel')
# 螢幕牆下方：一排小看板與暗色的平台
st.box((0, SB_Y - 0.4, 11.2), (76, 1.0, 1.6), 'fascia')
st.box((0, SB_Y - 1.0, 10.2), (76, 0.2, 0.14), 'ledstrip')
st.box((0, SB_Y + 2.0, 5.0), (78, 6.0, 10.0), 'dark')

# 照明塔：兩根立柱加橫檔，頂端是一整面燈箱
# 位置在看台外圍；改的話 playerSceneRuntime.ts 的光暈位置要一起改
for ang, r in ((6, 90), (62, 153), (118, 153), (174, 90), (250, 78), (290, 78)):
    # 內野的燈塔要高過三層看台的遮棚；外野兩座矮一點、往兩側移開，才不會被螢幕牆擋住
    TOWER_H = 34 if 45 < ang < 135 else 52
    ar = math.radians(ang)
    px, py = r * math.cos(ar), r * math.sin(ar)
    tx, ty = -math.sin(ar), math.cos(ar)                 # 切線方向
    yaw = ar + math.pi / 2
    for sgn in (-1, 1):
        st.box((px + tx * sgn * 1.6, py + ty * sgn * 1.6, TOWER_H / 2), (0.5, 0.5, TOWER_H), 'steel')
    for zz in range(4, TOWER_H, 5):
        st.box((px, py, zz), (3.4, 0.25, 0.25), 'steel', yaw)
    fx, fy = px * 0.985, py * 0.985
    st.box((fx, fy, TOWER_H + 3), (10.5, 0.5, 6.2), 'steel', yaw)
    for row in range(4):
        for cc in range(8):
            off = (cc - 3.5) * 1.22
            st.box((fx * 0.997 + tx * off, fy * 0.997 + ty * off, TOWER_H + 0.9 + row * 1.4), (0.95, 0.3, 1.05), 'lamp', yaw)
stadium = st.finish()

# ---------- 預先算好的陰影：凹處與遮蔽處的暗，直接寫進每個頂點的顏色 ----------
# 匯出後 three.js 會把頂點顏色乘進材質顏色，所以看台下方、牆腳、休息區會自然變暗，不用再多一張貼圖
if '--no-bake' not in argv:
    sc0 = bpy.context.scene
    sc0.render.engine = 'CYCLES'
    sc0.cycles.samples = 96
    if not sc0.world:
        sc0.world = bpy.data.worlds.new('bake_world')
    sc0.world.light_settings.distance = 14.0
    sc0.render.bake.target = 'VERTEX_COLORS'
    for ob in (field_obj, stadium):
        attr = ob.data.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
        ob.data.color_attributes.active_color = attr
        ob.data.color_attributes.render_color_index = ob.data.color_attributes.find('Col')
        bpy.ops.object.select_all(action='DESELECT')
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        def bake_once():
            bpy.ops.object.bake(type='AO')
            arr = np.zeros(len(attr.data) * 4, np.float32)
            attr.data.foreach_get('color', arr)
            # 以（面, 頂點）為鍵：翻面後同一個面裡的頂點順序會變，不能直接照順序對
            return {(pl.index, ob.data.loops[li].vertex_index): arr[li * 4] for pl in ob.data.polygons for li in pl.loop_indices}
        # 這些面是一片一片拼的，正反面朝向不一致；背面那側會被算成全黑。正反各算一次，取較亮的
        front = bake_once()
        ob.data.flip_normals()
        back_ = bake_once()
        ob.data.flip_normals()
        buf = np.ones((len(attr.data), 4), np.float32)
        for pl in ob.data.polygons:
            for li in pl.loop_indices:
                key = (pl.index, ob.data.loops[li].vertex_index)
                buf[li, :3] = max(front.get(key, 1.0), back_.get(key, 1.0))
        print('AO', ob.name, float(buf[:, 0].mean()), float(buf[:, 0].min()))
        buf[:, :3] = 0.38 + 0.62 * np.clip(buf[:, :3] / 0.95, 0, 1) ** 1.5
        attr.data.foreach_set('color', buf.ravel())
        ob.data.update()

# ---------- 匯出 ----------
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=True, export_image_format='JPEG',
                          export_vertex_color='ACTIVE', export_all_vertex_colors=False)
# 立體椅子的位置：每張 5 個 int16（x、y、高度為公分，角度 × 10000，分組），由 core/seats.ts 讀取
np.array([(x * 100, y * 100, z * 100, a * 10000, c) for x, y, z, a, c in SEATS]).round().astype('<i2').tofile(OUT.replace('.glb', '_seats.bin'))
print('SEATS', len(SEATS), 'CHUNKS', len({s_[4] for s_ in SEATS}))
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
print('TRIANGLES', tris)

# ---------- 預覽圖 ----------
if PREVIEW:
    sc = bpy.context.scene
    for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            sc.render.engine = e
            break
        except Exception:
            pass
    sc.render.resolution_x, sc.render.resolution_y = 1100, 620
    w = bpy.data.worlds.new('w'); sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    bg = w.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.45, 0.65, 0.90, 1); bg.inputs[1].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.5; sun.rotation_euler = (math.radians(48), 0, math.radians(-40)); col.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); col.objects.link(cam); sc.camera = cam
    cam.data.clip_end = 1000
    def shot(name, pos, look, lens=35):
        cam.data.lens = lens
        cam.location = pos
        dvec = Vector(look) - Vector(pos)
        cam.rotation_euler = dvec.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{PREVIEW}_{name}.png'
        bpy.ops.render.render(write_still=True)
    shot('catcher', (0, -7, 3.2), (0, 30, 2.0), 28)
    shot('aerial', (0, -70, 95), (0, 45, 0), 24)
    shot('pitcher', (0, 26, 3.0), (0, 0, 1.0), 35)
    shot('outfield', (0, 40, 6.0), (0, 125, 12.0), 30)
    shot('firstbase', (45, 10, 12.0), (-20, 30, 3.0), 26)
    shot('plate', (4, -6, 5.0), (0, 6, 0.0), 30)
