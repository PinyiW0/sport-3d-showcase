# 以 CC0 人體底模產生穿球衣的球員（v2：球衣、球褲、皮帶、鞋是獨立網格）
# 用法：blender -b --python blender/player-scene/build_player_v2.py -- <底模.gltf> <輸出前綴> [fabric_normal 輸出路徑]
#   會寫出 <輸出前綴>.blend 與數張預覽圖；再用 export_player.py 匯出 glb。
# 底模：Quaternius Universal Base Characters（CC0），Superhero_Male_FullBody.gltf
import bpy, bmesh, sys, math
import numpy as np
import os
from mathutils import Vector, Matrix, noise
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import player_gear as gear

argv = sys.argv[sys.argv.index('--') + 1:]
src, out = argv[0], argv[1]
fabric_out = argv[2] if len(argv) > 2 and not argv[2].startswith('--') else None
SHOTS = next((a[8:].split(',') for a in argv if a.startswith('--shots=')), None)      # 只算指定的預覽圖
FAST = '--fast' in argv            # 只看外形時跳過貼圖烘焙

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.data.objects if o.type == 'MESH' and 'SuperHero' in o.name)
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o is not body:
        mnames = [m.name for m in o.data.materials if m]
        print('EXTRA_MESH', o.name, len(o.data.vertices), mnames)
        bpy.data.objects.remove(o, do_unlink=True)
body.name = 'Body'
scene = bpy.context.scene


def mat(name, rgb, rough=0.8):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    return m


TEAM = (0.05, 0.12, 0.38)
MATS = {
    'skin': mat('M_Skin', (0.62, 0.42, 0.32), 0.7),
    'jersey': mat('M_Jersey', (0.93, 0.93, 0.90), 0.85),
    'pants': mat('M_Pants', (0.90, 0.90, 0.87), 0.85),
    'belt': mat('M_Belt', (0.03, 0.03, 0.04), 0.45),
    'sleeve': mat('M_Sleeve', TEAM, 0.8),
    'sock': mat('M_Sock', TEAM, 0.8),
    'shoe': mat('M_Shoe', (0.03, 0.03, 0.03), 0.45),
    'trim': mat('M_Trim', TEAM, 0.8),
    'sole': mat('M_Sole', (0.92, 0.92, 0.92), 0.6),
    'cap': mat('M_Cap', TEAM, 0.7),
    'helmet': mat('M_Helmet', TEAM, 0.25),
    'number': mat('M_Number', TEAM, 0.7),
}
order = ['skin', 'jersey', 'pants', 'belt', 'sleeve', 'sock', 'shoe', 'trim', 'sole']
body.data.materials.clear()
for k in order:
    body.data.materials.append(MATS[k])

bones = arm.data.bones
me = body.data
sh_x = abs(bones['upperarm_l'].head_local.x)
el_x = abs(bones['lowerarm_l'].head_local.x)
knee_z = bones['calf_l'].head_local.z
ankle_z = bones['foot_l'].head_local.z
BELT_Z = 1.035
BELT_H = 0.022
SLEEVE_X = sh_x + 0.62 * (el_x - sh_x)
TRIM_W = 0.016
WRIST_X = abs(bones['hand_l'].head_local.x) - 0.01
NECK_Z = bones['neck_01'].head_local.z + 0.050      # 領口上緣：蓋住下半段脖子，脖子被拉動時露出的是領子
SOCK_Z = knee_z - 0.10
SHOE_Z = ankle_z + 0.045
SOLE_Z = 0.022
NECK_HALF_W = 0.12

bm = bmesh.new()
bm.from_mesh(me)

# 清掉身體以外的零碎網格（牙齒、口腔內側等），並把留下的破洞補起來，臉才不會出現白色的洞
# 匯入時頂點會在 UV 接縫處被拆開，先黏回去才看得出哪些是真正獨立的零件
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
bm.verts.index_update()
seen = set()
islands = []
for v0 in bm.verts:
    if v0.index in seen:
        continue
    stack = [v0]
    comp = []
    seen.add(v0.index)
    while stack:
        v = stack.pop()
        comp.append(v)
        for e in v.link_edges:
            o = e.other_vert(v)
            if o.index not in seen:
                seen.add(o.index)
                stack.append(o)
    islands.append(comp)
islands.sort(key=len, reverse=True)
print('ISLANDS', [(len(c), round(min(v.co.z for v in c), 2), round(max(v.co.z for v in c), 2)) for c in islands])
for comp in islands[1:]:
    bmesh.ops.delete(bm, geom=comp, context='VERTS')
bound = [e for e in bm.edges if e.is_boundary]
print('BOUNDARY_EDGES', len(bound))
if bound:
    bmesh.ops.holes_fill(bm, edges=bound, sides=0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.verts.ensure_lookup_table()

# 嘴巴：底模的嘴是張開的，裡面有口腔與牙齒。把嘴唇後方的內部面刪掉，再把開口補平
head_top = max(v.co.z for v in bm.verts)
kill = []
for v in bm.verts:
    dzv = head_top - v.co.z
    if 0.166 < dzv < 0.204 and abs(v.co.x) < 0.034 and v.co.y < 0:
        front = min(o.co.y for o in bm.verts if abs(o.co.x - v.co.x) < 0.008 and abs(o.co.z - v.co.z) < 0.004 and o.co.y < 0)
        if v.co.y > front + 0.006:
            kill.append(v)
print('MOUTH_INNER', len(kill))
bmesh.ops.delete(bm, geom=kill, context='VERTS')
hole = [e for e in bm.edges if e.is_boundary]
print('MOUTH_HOLE_EDGES', len(hole))
if hole:
    bmesh.ops.holes_fill(bm, edges=hole, sides=0)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
bm.verts.index_update()

def clamp01(v):
    return max(0.0, min(1.0, v))


# ---- 身體底模：只修臉與腳底，不再把身體推成衣服 ----
hv = [v for v in bm.verts if v.co.z > NECK_Z + 0.03 and abs(v.co.x) < NECK_HALF_W]
for _ in range(3):
    bmesh.ops.smooth_vert(bm, verts=hv, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
for v in bm.verts:
    if v.co.z < 0.0:
        v.co.z = 0.0
bm.to_mesh(me)
bm.free()
me.update()

COLLAR_Z = bones['neck_01'].head_local.z + 0.015       # 領口：脖子根部
NECK_Y = bones['neck_01'].head_local.y
V_Z = COLLAR_Z - 0.065                                 # V 領最低點
V_SLOPE = 1.3
SLEEVE2_X = sh_x + 0.72 * (el_x - sh_x)                # 短袖袖口：接近手肘
JERSEY_BOTTOM = BELT_Z + 0.012                         # 下擺紮進皮帶
PANTS_TOP = BELT_Z + 0.022
PANTS_HEM = SHOE_Z + 0.012                             # 長褲蓋到鞋面
CROTCH_Z = bones['thigh_l'].head_local.z - 0.06
LEG_Y = bones['calf_l'].head_local.y
SOCK_TOP = SHOE_Z + 0.16


def in_neck_opening(c):
    """領口與 V 領開口（這裡露出皮膚）"""
    if abs(c.x) >= NECK_HALF_W:
        return False
    if c.z > COLLAR_Z:
        return True
    return c.y < NECK_Y and c.z > V_Z + V_SLOPE * abs(c.x)


def relax_ring(near, rounds):
    """沿著邊緣來回平滑（一收一放，開口不會越縮越小）"""
    for r in range(rounds * 2):
        k = 0.55 if r % 2 == 0 else -0.57
        new = {v: v.co + (sum((o.co for o in ns), Vector()) / len(ns) - v.co) * k for v, ns in near.items()}
        for v, c in new.items():
            v.co = c


def relax_edges(g, rounds=14):
    """開口是照整格切的，邊緣呈鋸齒：把每個開口的邊緣抹順"""
    near = {}
    for e in g.edges:
        if e.is_boundary:
            for v in e.verts:
                near.setdefault(v, []).append(e.other_vert(v))
    relax_ring(near, rounds)
    return near


def neck_loop(near):
    """領口那一圈的點，照順序"""
    start = max(near, key=lambda v: v.co.z)
    loop, prev, cur = [start], None, start
    while True:
        nxt = next((o for o in near[cur] if o is not prev), None)
        if nxt is None or nxt is start:
            return [v.co.copy() for v in loop]
        loop.append(nxt)
        prev, cur = cur, nxt


COLLAR = []


def line_sleeves(g, cuff, rim_edges):
    """袖子內裡：從袖口往裡面走一小段，再收到手臂上，往袖口看才不會看穿"""
    for depth, inward in ((0.014, lambda off: 0.004), (0.0, lambda off: off)):
        edges = [e for e in g.edges if e.is_boundary and all(v in cuff for v in e.verts)]
        for e in edges:
            e.smooth = False
        ret = bmesh.ops.extrude_edge_only(g, edges=edges)
        nxt = {}
        for nv in (x for x in ret['geom'] if isinstance(x, bmesh.types.BMVert)):
            old = next(e.other_vert(nv) for e in nv.link_edges if e.other_vert(nv) in cuff)
            n, off = cuff[old]
            nv.co = old.co - n * inward(off)
            nv.co.x -= math.copysign(depth, old.co.x)
            nxt[nv] = (n, off)
        for f in g.faces:
            if any(v in nxt for v in f.verts):
                f.material_index = 0
        cuff = nxt
    for e in rim_edges:
        if all(abs(v.co.x) > SLEEVE2_X - 0.01 for v in e.verts):
            e.smooth = False


def make_garment(name, planes, keep, offset_fn, smooth_n, keys, mat_fn, rim=True):
    """從身體表面複製一塊，抹平肌肉、依部位推出不同距離，開口往內翻一圈做出厚度。
    頂點權重跟著複製過來，所以不用另外綁骨。"""
    g = bmesh.new()
    g.from_mesh(me)
    for co, no in planes:
        bmesh.ops.bisect_plane(g, geom=g.verts[:] + g.edges[:] + g.faces[:], plane_co=co, plane_no=no)
    bmesh.ops.delete(g, geom=[f for f in g.faces if not keep(f.calc_center_median())], context='FACES')
    g.normal_update()
    for f in g.faces:          # 在平滑與外推之前分區：切線與材質邊界才對得上
        f.material_index = keys.index(mat_fn(f.calc_center_median(), f.normal))
    edge_v = {v for e in g.edges if e.is_boundary for v in e.verts}
    inner = [v for v in g.verts if v not in edge_v]
    for _ in range(smooth_n):
        bmesh.ops.smooth_vert(g, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    g.normal_update()
    moved = {}
    for v in g.verts:
        off = offset_fn(v.co, v.normal)
        moved[v] = (v.normal.copy(), off)
        v.co += v.normal * off
    if name == 'Jersey':
        near = relax_edges(g)
        ring = {v: ns for v, ns in near.items() if abs(v.co.x) < 0.2 and v.co.z > V_Z - 0.05}
        relax_ring(ring, 40)                                     # 領口再多抹幾次：這圈離鏡頭近，一點波浪都看得到
        for v in near:
            if abs(v.co.x) > SLEEVE2_X - 0.03:
                v.co.x = math.copysign(SLEEVE2_X, v.co.x)
        COLLAR.extend(neck_loop(near))
    g.normal_update()
    if rim:
        bedges = [e for e in g.edges if e.is_boundary]
        edge_mat = {e: e.link_faces[0].material_index for e in bedges}
        ret = bmesh.ops.extrude_edge_only(g, edges=bedges)
        new_v = [x for x in ret['geom'] if isinstance(x, bmesh.types.BMVert)]
        cuff = {}
        for nv in new_v:
            old = next(e.other_vert(nv) for e in nv.link_edges if e.other_vert(nv) in moved)
            n, off = moved[old]
            if name == 'Jersey' and abs(old.co.x) > SLEEVE2_X - 0.01:
                cuff[nv] = (Vector((0, n.y, n.z)).normalized(), off)
                nv.co = old.co - cuff[nv][0] * 0.003                 # 袖口只有布的厚度
            else:
                nv.co = old.co - n * (off + 0.008)
        for f in g.faces:
            if any(v in new_v for v in f.verts):
                src = [e for e in f.edges if e in edge_mat]
                if src:
                    f.material_index = edge_mat[src[0]]
        if cuff:
            line_sleeves(g, cuff, bedges)
    bmesh.ops.recalc_face_normals(g, faces=g.faces[:])
    m = bpy.data.meshes.new(name)
    g.to_mesh(m)
    g.free()
    ob = bpy.data.objects.new(name, m)
    scene.collection.objects.link(ob)
    for k in keys:
        m.materials.append(MATS[k])
    for p in m.polygons:
        p.use_smooth = True
    for vg in body.vertex_groups:
        ob.vertex_groups.new(name=vg.name)
    ob.parent = arm
    md = ob.modifiers.new('Armature', 'ARMATURE')
    md.object = arm
    return ob


def folds(co, zc, amp):
    """腰、膝附近的橫向皺褶（幾何層級的粗皺褶；細皺褶之後用法線圖）"""
    w = math.exp(-((co.z - zc) / 0.07) ** 2)
    return amp * w * math.sin(46 * co.z + 9 * math.sin(7 * co.x + 5 * co.y))


ZP = (0, 0, 1)
XP = (1, 0, 0)

# ---- 球衣：寬鬆、腰上方鼓起、短袖到手肘上方、V 領、門襟滾邊 ----
vn = Vector((V_SLOPE, 0, 1)).normalized()
vn2 = Vector((-V_SLOPE, 0, 1)).normalized()


def jersey_offset(co, n):
    ax = abs(co.x)
    base = 0.014
    torso = clamp01((sh_x + 0.02 - ax) / 0.05)                       # 1＝軀幹，0＝袖子
    blouse = 0.015 * math.exp(-((co.z - (BELT_Z + 0.065)) / 0.055) ** 2) * torso
    tuck = clamp01((co.z - JERSEY_BOTTOM) / 0.03)                    # 下擺收回皮帶
    sleeve = 0.008 * clamp01((ax - sh_x) / (SLEEVE2_X - sh_x)) * (1 - torso)
    side = 0.012 * torso * abs(n.x) * clamp01((1.40 - co.z) / 0.2)   # 腰側比胸口更鬆
    return (base + blouse + side) * (0.45 + 0.55 * tuck) + sleeve + folds(co, BELT_Z + 0.10, 0.004) * torso


def jersey_mat(c, n):
    ax = abs(c.x)
    if ax > SLEEVE2_X - TRIM_W:
        return 'trim'
    if c.y < NECK_Y and 0.011 < ax < 0.019 and c.z < V_Z + 0.02:
        return 'trim'                                               # 門襟兩側的滾邊
    return 'jersey'


jersey = make_garment(
    'Jersey',
    [((0, 0, JERSEY_BOTTOM), ZP), ((0, 0, COLLAR_Z), ZP), ((0, 0, V_Z), vn), ((0, 0, V_Z), vn2)]
    + [((s * x, 0, 0), XP) for s in (1, -1) for x in (SLEEVE2_X, SLEEVE2_X - TRIM_W, 0.011, 0.019)],
    lambda c: c.z > JERSEY_BOTTOM and abs(c.x) < SLEEVE2_X and not in_neck_opening(c),
    jersey_offset, 10, ['jersey', 'trim'], jersey_mat)


# 門襟兩條滾邊拉直：平滑過的網格邊緣會左右飄
_jb = bmesh.new()
_jb.from_mesh(jersey.data)
_trim = jersey.data.materials.find('M_Trim')
for v in _jb.verts:
    kinds = {f.material_index == _trim for f in v.link_faces}
    if len(kinds) == 2 and SLEEVE2_X - TRIM_W * 1.8 < abs(v.co.x) < SLEEVE2_X - TRIM_W * 0.4:
        v.co.x = math.copysign(SLEEVE2_X - TRIM_W, v.co.x)               # 袖口配色的分界線也拉直
    if len(kinds) == 2 and abs(v.co.x) < 0.035 and v.co.z < V_Z - 0.03 and v.co.y < 0:
        other = next(f for f in v.link_faces if f.material_index != _trim)
        v.co.x = math.copysign(0.011 if abs(other.calc_center_median().x) < abs(v.co.x) else 0.020, v.co.x)
_jb.to_mesh(jersey.data)
_jb.free()

_th = bones['thigh_l'].head_local
_ft = bones['foot_l'].head_local
LEG_P0 = Vector((0, _th.y, _th.z))
_ax = Vector((0, _ft.y - _th.y, _ft.z - _th.z)).normalized()
LEG_N = Vector((0, _ax.z, -_ax.y))          # 側面看與腿垂直的方向：褲線沿著腿走，不是筆直往下


def leg_x(z):
    """腿中心線的 x（依大腿、膝、踝三個骨頭位置內插）"""
    pts = [bones[b].head_local for b in ('thigh_l', 'calf_l', 'foot_l')]
    a, b = (pts[0], pts[1]) if z > pts[1].z else (pts[1], pts[2])
    t = clamp01((a.z - z) / max(a.z - b.z, 1e-6))
    return abs(a.x + (b.x - a.x) * t)


MATS['stripe'] = mat('M_Stripe', TEAM, 0.8)


# ---- 球褲：直筒長褲，蓋到鞋面，外側一條褲線 ----
def pants_offset(co, n):
    t = clamp01((CROTCH_Z - co.z) / (CROTCH_Z - knee_z))             # 0＝胯，1＝膝
    below = clamp01((knee_z - co.z) / (knee_z - PANTS_HEM))          # 0＝膝，1＝褲腳
    off = 0.012 + 0.012 * t + 0.016 * below
    inward = clamp01(-n.x * (1 if co.x > 0 else -1))                 # 大腿內側：兩腿之間不要互相穿過
    if co.z < CROTCH_Z + 0.05:
        off *= 1 - 0.75 * inward * clamp01((0.10 - abs(co.x)) / 0.05 + 0.4)
    top = clamp01((PANTS_TOP - co.z) / 0.03)
    return off * (0.5 + 0.5 * top) + folds(co, knee_z + 0.02, 0.004) + folds(co, PANTS_HEM + 0.05, 0.005)


def pants_mat(c, n):
    if abs(c.x) > leg_x(c.z) + 0.02 and abs((Vector((0, c.y, c.z)) - LEG_P0).dot(LEG_N)) < 0.011 and c.z < BELT_Z - 0.03:
        return 'stripe'
    return 'pants'


pants = make_garment(
    'Pants',
    [((0, 0, PANTS_TOP), ZP), ((0, 0, PANTS_HEM), ZP), (tuple(LEG_P0 + LEG_N * 0.011), tuple(LEG_N)), (tuple(LEG_P0 - LEG_N * 0.011), tuple(LEG_N))],
    lambda c: PANTS_HEM < c.z < PANTS_TOP and abs(c.x) < 0.40,
    pants_offset, 10, ['pants', 'stripe'], pants_mat)

# ---- 襪：往上延伸進褲管（屈膝時褲腳抬起也不會露出空洞）----
socks = make_garment(
    'Socks', [((0, 0, SOCK_TOP), ZP), ((0, 0, SHOE_Z - 0.01), ZP)],
    lambda c: SHOE_Z - 0.01 < c.z < SOCK_TOP and abs(c.x) < 0.40,
    lambda co, n: 0.004, 4, ['sock'], lambda c, n: 'sock', rim=False)

# ---- 身體：被衣服蓋住的皮膚直接刪掉，剩下頭、脖子、V 領內側、手臂 ----
bm = bmesh.new()
bm.from_mesh(me)
for co, no in [((0, 0, COLLAR_Z), ZP), ((0, 0, V_Z), vn), ((0, 0, V_Z), vn2)] + \
        [((s * x, 0, 0), XP) for s in (1, -1) for x in (SLEEVE2_X - 0.03, WRIST_X)]:
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)


def body_keep(c):
    if abs(c.x) > SLEEVE2_X - 0.03:
        return True
    lifted = Vector((c.x, c.y, c.z + 0.065))                         # 領口內側多留 6.5 cm，衣領動起來不會露洞
    return in_neck_opening(lifted)


bmesh.ops.delete(bm, geom=[f for f in bm.faces if not body_keep(f.calc_center_median())], context='FACES')
arm_v = [v for v in bm.verts if SLEEVE2_X - 0.03 < abs(v.co.x) < WRIST_X]
for _ in range(4):
    bmesh.ops.smooth_vert(bm, verts=arm_v, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
MATS['glove'] = mat('M_Glove', (0.92, 0.92, 0.94), 0.6)
order = ['skin', 'sleeve', 'glove']
body.data.materials.clear()
for k in order:
    body.data.materials.append(MATS[k])
for f in bm.faces:
    c = f.calc_center_median()
    f.material_index = 2 if abs(c.x) > WRIST_X else (1 if abs(c.x) > SLEEVE2_X - 0.03 else 0)
head_me = me.copy()                                                  # 帽子、頭盔用完整的頭型
_hb = bmesh.new()
_hb.from_mesh(head_me)
_hv = [v for v in _hb.verts if v.co.z > NECK_Z + 0.03 and abs(v.co.x) < NECK_HALF_W]
_z0 = max(v.co.z for v in _hv)
for _ in range(8):                                                   # 帽子要貼的是抹平的頭型，不跟著眉骨與耳朵起伏
    bmesh.ops.smooth_vert(_hb, verts=_hv, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
_dz = _z0 - max(v.co.z for v in _hv)                                 # 抹平會讓頭縮小，補回高度，帽子才不會往下掉蓋住眼睛
for v in _hv:
    v.co.z += _dz
_hb.to_mesh(head_me)
_hb.free()
bm.to_mesh(me)
bm.free()
me.update()
for p in me.polygons:
    p.use_smooth = True
me_body = me
me = head_me



# ---- 貼圖烘焙：細皺褶算成法線圖，凹處陰影算成陰影圖（球衣與球褲共用一張）----
def wrinkle(co, kind):
    n1 = noise.noise(co * 7.0)
    n2 = noise.noise(co * 38.0)
    h = 0.0004 * n2
    ax = abs(co.x)
    g = lambda d, s: math.exp(-(d / s) ** 2)
    if kind == 'jersey':
        torso = clamp01((sh_x - ax) / 0.04)
        h += 0.0045 * g(co.z - (BELT_Z + 0.075), 0.06) * math.sin(62 * co.z + 7 * n1) * torso          # 腰上方的橫褶
        d_pit = math.hypot(ax - (sh_x - 0.02), co.z - (bones['upperarm_l'].head_local.z - 0.09))
        h += 0.0045 * g(d_pit, 0.10) * math.sin(58 * (0.75 * ax + 0.65 * co.z) + 6 * n1)                # 腋下往胸口的斜褶
        h += 0.0030 * clamp01((ax - sh_x) / 0.05) * math.sin(70 * ax + 6 * n1)                          # 袖子的環褶
        h += 0.0020 * torso * math.sin(34 * co.x + 5 * n1) * clamp01((1.42 - co.z) / 0.15)              # 垂墜的直褶
    else:
        h += 0.0050 * g(co.z - knee_z, 0.07) * math.sin(66 * co.z + 7 * n1)                             # 膝蓋的橫褶
        d_cr = math.hypot(co.x, co.z - CROTCH_Z)
        h += 0.0045 * g(d_cr, 0.13) * math.sin(52 * (co.z + 0.8 * ax) + 6 * n1)                         # 胯下的斜褶
        h += 0.0060 * g(co.z - (PANTS_HEM + 0.05), 0.05) * math.sin(85 * co.z + 6 * n1)                 # 褲腳堆疊
        h += 0.0018 * math.sin(40 * co.y + 30 * co.x + 5 * n1)                                          # 垂墜的直褶
    return h * 1.9


def bake_garments(objs, size=2048):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs:
        while ob.data.uv_layers:
            ob.data.uv_layers.remove(ob.data.uv_layers[0])
        ob.data.uv_layers.new(name='UVMap')
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.006)
    bpy.ops.object.mode_set(mode='OBJECT')

    # 皺褶高度圖：細分後的網格把每個頂點的皺褶高度寫成顏色，直接照貼圖座標輸出（不用射線，不會有雜點）
    H_RANGE = 0.02
    img_h = bpy.data.images.new('cloth_height', size, size, alpha=False, float_buffer=True, is_data=True)
    img_h.pixels = np.tile(np.array([0.5, 0.5, 0.5, 1.0], np.float32), size * size)
    img_n = bpy.data.images.new('cloth_normal', size, size, alpha=False, is_data=True)
    img_a = bpy.data.images.new('cloth_ao', size // 2, size // 2, alpha=False)
    mats = {m for ob in objs for m in ob.data.materials}
    nodes = {}
    for m in mats:
        nt = m.node_tree
        tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img_n
        ta = nt.nodes.new('ShaderNodeTexImage'); ta.image = img_a
        nodes[m] = (tn, ta)
    hm = bpy.data.materials.new('tmp_height')
    hm.use_nodes = True
    hnt = hm.node_tree
    hnt.nodes.clear()
    h_attr = hnt.nodes.new('ShaderNodeAttribute'); h_attr.attribute_name = 'h'
    h_emit = hnt.nodes.new('ShaderNodeEmission')
    h_out = hnt.nodes.new('ShaderNodeOutputMaterial')
    h_tex = hnt.nodes.new('ShaderNodeTexImage'); h_tex.image = img_h
    hnt.links.new(h_attr.outputs['Color'], h_emit.inputs['Color'])
    hnt.links.new(h_emit.outputs['Emission'], h_out.inputs['Surface'])
    hnt.nodes.active = h_tex

    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 32
    scene.render.bake.margin = 12
    area3d = 0.0
    area_uv = 0.0
    for ob in objs:
        hi = ob.copy()
        hi.data = ob.data.copy()
        scene.collection.objects.link(hi)
        hi.modifiers.clear()
        hi.parent = None
        uvl = hi.data.uv_layers.active.data
        for pl in hi.data.polygons:
            area3d += pl.area
            uv = [uvl[li].uv for li in pl.loop_indices]
            area_uv += abs(sum((uv[k].x * uv[(k + 1) % len(uv)].y - uv[(k + 1) % len(uv)].x * uv[k].y) for k in range(len(uv)))) / 2
        sub = hi.modifiers.new('sub', 'SUBSURF')
        sub.levels = 3
        sub.subdivision_type = 'SIMPLE'
        bpy.ops.object.select_all(action='DESELECT')
        hi.select_set(True)
        bpy.context.view_layer.objects.active = hi
        bpy.ops.object.modifier_apply(modifier='sub')
        kind = 'jersey' if ob.name == 'Jersey' else 'pants'
        col = hi.data.color_attributes.new('h', 'FLOAT_COLOR', 'POINT')
        for v in hi.data.vertices:
            c = clamp01(wrinkle(v.co, kind) / H_RANGE + 0.5)
            col.data[v.index].color = (c, c, c, 1.0)
        hi.data.materials.clear()
        hi.data.materials.append(hm)
        bpy.ops.object.bake(type='EMIT', use_selected_to_active=False, use_clear=False, margin=12)
        bpy.data.objects.remove(hi, do_unlink=True)
    # 高度圖 → 法線圖：一個像素對應的實際長度由「表面積 ÷ 貼圖面積」估出
    texel = math.sqrt(area3d / max(area_uv * size * size, 1e-9))
    print('TEXEL_M', texel)
    Hm = np.array(img_h.pixels[:], np.float32).reshape(size, size, 4)[:, :, 0]
    Hm = (Hm - 0.5) * H_RANGE
    for _ in range(2):
        Hm = (Hm + np.roll(Hm, 1, 0) + np.roll(Hm, -1, 0) + np.roll(Hm, 1, 1) + np.roll(Hm, -1, 1)) / 5
    dx = (np.roll(Hm, -1, 1) - np.roll(Hm, 1, 1)) / (2 * texel)
    dy = (np.roll(Hm, -1, 0) - np.roll(Hm, 1, 0)) / (2 * texel)
    ln = np.sqrt(dx ** 2 + dy ** 2 + 1)
    img_n.pixels = np.stack([-dx / ln * 0.5 + 0.5, -dy / ln * 0.5 + 0.5, 1 / ln * 0.5 + 0.5, np.ones_like(ln)], -1).astype(np.float32).ravel()
    bpy.data.images.remove(img_h)
    # 皺褶凹處的暗：高度比周圍低的地方變暗（之後乘進陰影圖）
    blur = Hm.copy()
    for _ in range(40):
        blur = (blur + np.roll(blur, 3, 0) + np.roll(blur, -3, 0) + np.roll(blur, 3, 1) + np.roll(blur, -3, 1)) / 5
    cavity = np.clip(1.0 + (Hm - blur) / 0.016, 0.66, 1.05)
    cavity = cavity.reshape(size // 2, 2, size // 2, 2).mean((1, 3))
    # 陰影圖：場景裡的身體、皮帶、鞋都會遮光
    for m in mats:
        m.node_tree.nodes.active = nodes[m][1]
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objs:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.bake(type='AO', use_selected_to_active=False, use_clear=True, margin=12)
    # 陰影圖拉高對比：只留凹處的暗，平坦處接近全白
    px = np.array(img_a.pixels[:], np.float32).reshape(-1, 4)
    print('AO_MEAN', float(px[:, 0].mean()), float(px[:, 0].min()))
    px[:, :3] = np.clip(np.clip(px[:, :3] / 0.92, 0, 1) ** 1.3 * cavity.reshape(-1, 1), 0.55, 1)
    img_a.pixels = px.ravel()
    img_n.pack()
    img_a.pack()
    for m in mats:
        nt = m.node_tree
        bsdf = nt.nodes['Principled BSDF']
        tn, ta = nodes[m]
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
        mix = nt.nodes.new('ShaderNodeMix')
        mix.data_type = 'RGBA'
        mix.blend_type = 'MULTIPLY'
        mix.inputs[0].default_value = 1.0
        mix.inputs[7].default_value = bsdf.inputs['Base Color'].default_value[:]      # 6、7 是顏色版的 A、B
        nt.links.new(ta.outputs['Color'], mix.inputs[6])
        nt.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
        try:
            scene.render.engine = e
            break
        except Exception:
            pass


if not FAST:
    bake_garments([jersey, pants])

# ---- 打者護具（只有打者顯示）：前腳護腿、前手護肘。右打者的前側是左邊（模型的 +X）----
LS = 1 if bones['hand_l'].head_local.x > 0 else -1      # 左側在 +X 還是 -X
print('LEFT_SIGN', LS)
MATS['guard'] = mat('M_Guard', TEAM, 0.35)
MATS['strap'] = mat('M_Strap', (0.03, 0.03, 0.04), 0.6)
GUARD_TOP = knee_z - 0.04
GUARD_BOT = SHOE_Z + 0.03
EL_Z = bones['lowerarm_l'].head_local.z
elbow_guard = make_garment(
    'ElbowGuard',
    [((LS * (el_x - 0.07), 0, 0), XP), ((LS * (el_x + 0.06), 0, 0), XP), ((0, 0, EL_Z + 0.012), ZP)],
    lambda c: el_x - 0.07 < c.x * LS < el_x + 0.06 and c.z < EL_Z + 0.012,
    lambda co, n: 0.016, 6, ['guard'], lambda c, n: 'guard')

def skinned(name, bmsh, mat_key, bone='Head'):
    m = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bmsh, faces=bmsh.faces[:])
    bmsh.to_mesh(m)
    bmsh.free()
    ob = bpy.data.objects.new(name, m)
    scene.collection.objects.link(ob)
    m.materials.append(MATS[mat_key])
    for p in m.polygons:
        p.use_smooth = True
    if bone:
        vg = ob.vertex_groups.new(name=bone)
        vg.add(range(len(m.vertices)), 1.0, 'REPLACE')
    ob.parent = arm
    md = ob.modifiers.new('Armature', 'ARMATURE')
    md.object = arm
    return ob


# ---- 配件：形狀在 player_gear.py ----
from mathutils.kdtree import KDTree


def add_part(name, bmsh, mats, weights):
    """weights：骨頭名稱（整件跟著同一根骨頭），或「座標 → {骨頭: 權重}」的函式"""
    m = bpy.data.meshes.new(name)
    bmsh.to_mesh(m)
    bmsh.free()
    ob = bpy.data.objects.new(name, m)
    scene.collection.objects.link(ob)
    for k in mats:
        m.materials.append(MATS[k])
    for v in m.vertices:
        w = {weights: 1.0} if isinstance(weights, str) else weights(v.co)
        for b, x in w.items():
            if x > 1e-4:
                (ob.vertex_groups.get(b) or ob.vertex_groups.new(name=b)).add([v.index], x, 'REPLACE')
    ob.parent = arm
    ob.modifiers.new('Armature', 'ARMATURE').object = arm
    return ob


def weights_like(src, k=12):
    """照附近 k 個頂點的平均權重：帶子才會跟著衣服動，又不會一節一節"""
    tree = KDTree(len(src.data.vertices))
    for v in src.data.vertices:
        tree.insert(v.co, v.index)
    tree.balance()
    names = {g.index: g.name for g in src.vertex_groups}

    def fn(co):
        acc = {}
        for _, idx, dist in tree.find_n(co, k):
            f = 1 / (dist + 0.01)
            for g in src.data.vertices[idx].groups:
                acc[names[g.group]] = acc.get(names[g.group], 0) + g.weight * f
        best = sorted(acc.items(), key=lambda x: -x[1])[:4]
        tot = sum(x for _, x in best) or 1
        return {b: x / tot for b, x in best}
    return fn


def steady_collar(ob, reach=0.10, keep=0.12):
    """領口附近少跟著肩膀與脖子走、多跟著胸口走：手臂揮出去、轉頭時，領子才不會被扯成波浪或冒出尖角"""
    tree = KDTree(len(COLLAR))
    for i, c in enumerate(COLLAR):
        tree.insert(c, i)
    tree.balance()
    names = {g.index: g.name for g in ob.vertex_groups}
    chest = ob.vertex_groups['spine_03']
    for v in ob.data.vertices:
        t = clamp01(1 - tree.find(v.co)[2] / reach)
        t = t * t * (3 - 2 * t) * (1 - keep)
        if t <= 0:
            continue
        taken = 0
        for g in list(v.groups):
            if names[g.group].startswith(('clavicle', 'upperarm', 'neck')):
                taken += g.weight * t
                g.weight *= 1 - t
        if taken:
            chest.add([v.index], taken, 'ADD')


for _ob in (jersey, body):
    steady_collar(_ob)


def soften_shoulders(ob, rounds=12):
    """肩膀與腋下的權重和鄰居平均幾次：手臂舉高時布料平順地彎，不會折出硬邊"""
    names = {g.index: g.name for g in ob.vertex_groups}
    weights = [{names[g.group]: g.weight for g in v.groups if g.weight > 0} for v in ob.data.vertices]
    near = [[] for _ in weights]
    for e in ob.data.edges:
        a, b = e.vertices
        near[a].append(b)
        near[b].append(a)
    blend = [clamp01(1 - abs(abs(v.co.x) - sh_x) / 0.14) ** 0.5 for v in ob.data.vertices]
    active = [i for i, t in enumerate(blend) if t > 0 and near[i]]
    for _ in range(rounds):
        fresh = {}
        for i in active:
            t = blend[i] * 0.6
            acc = {b: w * (1 - t) for b, w in weights[i].items()}
            for j in near[i]:
                for b, w in weights[j].items():
                    acc[b] = acc.get(b, 0) + w * t / len(near[i])
            fresh[i] = acc
        for i, acc in fresh.items():
            weights[i] = acc
    for i in active:
        best = sorted(weights[i].items(), key=lambda x: -x[1])[:4]
        total = sum(w for _, w in best)
        for g in ob.vertex_groups:
            g.remove([i])
        for b, w in best:
            ob.vertex_groups[b].add([i], w / total, 'REPLACE')


soften_shoulders(jersey)

for key, args in {
    'mitt': ('M_Mitt', (0.33, 0.145, 0.055), 0.5), 'mitt_lace': ('M_MittLace', (0.66, 0.46, 0.25), 0.7),
    'mitt_web': ('M_MittWeb', (0.20, 0.085, 0.035), 0.55), 'outsole': ('M_Outsole', (0.05, 0.05, 0.055), 0.6),
    'accent': ('M_ShoeAccent', (0.85, 0.85, 0.87), 0.45), 'lace': ('M_ShoeLace', (0.93, 0.93, 0.93), 0.8),
    'tongue': ('M_ShoeTongue', (0.07, 0.07, 0.08), 0.8), 'loop': ('M_BeltLoop', (0.82, 0.82, 0.80), 0.85),
    'buckle': ('M_Buckle', (0.75, 0.72, 0.62), 0.3), 'button': ('M_Button', (0.86, 0.86, 0.84), 0.4),
    'seam': ('M_CapSeam', (0.03, 0.06, 0.2), 0.8), 'hole': ('M_Hole', (0.01, 0.01, 0.012), 0.9),
    'cuff': ('M_GloveCuff', TEAM, 0.6), 'mask': ('M_Mask', (0.035, 0.04, 0.05), 0.35),
}.items():
    MATS[key] = mat(*args)
MATS['buckle'].node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 1.0

GLOVE = ['mitt', 'mitt_lace', 'mitt_web']
mitt = add_part('MittL', gear.glove(bones['hand_l'].head_local, LS), GLOVE, 'hand_l')        # 右投手戴左手
mitt_r = add_part('MittR', gear.glove(bones['hand_r'].head_local, -LS), GLOVE, 'hand_r')     # 左投手戴右手
for side, sgn in (('l', LS), ('r', -LS)):
    add_part('Shoe' + side.upper(), gear.shoe(sgn), ['shoe', 'sole', 'outsole', 'accent', 'lace', 'tongue'],
             lambda co, b=side: {f'ball_{b}': gear.ball_weight(co), f'foot_{b}': 1 - gear.ball_weight(co)})
waist = gear.bvh_of([pants, jersey])
add_part('Belt', gear.belt(waist, BELT_Z, 0.02), ['belt', 'buckle', 'loop'], weights_like(pants, 40))


def calf_center(z, sign=LS):
    a, b = bones['calf_l'].head_local, bones['foot_l'].head_local
    t = (a.z - z) / (a.z - b.z)
    return Vector((sign * abs(a.x), a.y + (b.y - a.y) * t, z))


add_part('LegGuard', gear.leg_guard(gear.bvh_of([pants]), LS, GUARD_TOP, GUARD_BOT + 0.02, calf_center), ['guard', 'strap'], 'calf_l')
# 捕手裝備：右腳護腿與護胸（左腳護腿與打者共用）
chest_parts = [
    add_part('LegGuardR', gear.leg_guard(gear.bvh_of([pants]), -LS, GUARD_TOP, GUARD_BOT + 0.02, lambda z: calf_center(z, -LS)), ['guard', 'strap'], 'calf_r'),
    add_part('ChestGuard', gear.chest_guard(gear.bvh_of([jersey, pants]), V_Z + 0.075, BELT_Z - 0.03, 0.02), ['guard', 'strap'], weights_like(jersey, 30)),
]
skin_bvh = gear.bvh_of([body])
_h = bones['hand_l'].head_local
for side, sgn in (('l', LS), ('r', -LS)):
    add_part('GloveCuff' + side.upper(), gear.glove_cuff(skin_bvh, abs(_h.x) + 0.004, _h.y, _h.z, sgn), ['cuff', 'accent'], weights_like(body, 20))
_cb = bmesh.new()
_pts = [c + Vector((0, 0, 0.001)) for c in COLLAR]
gear.tube(_cb, _pts, 0.0065, 8, 0, closed=True)
bmesh.ops.recalc_face_normals(_cb, faces=_cb.faces[:])
add_part('CollarTrim', _cb, ['trim'], weights_like(jersey, 6))         # 領口滾邊
add_part('DetailButtons', gear.jersey_buttons(gear.bvh_of([jersey]), V_Z - 0.035, BELT_Z + 0.06), ['button'], weights_like(jersey))

# ---- 臉：不做眼睛。眼眶裡是摺疊好幾層的眼皮，抹不平，所以整塊切掉再補一片平滑的新面 ----
_fb = bmesh.new()
_fb.from_mesh(body.data)
_dl = _fb.verts.layers.deform.verify()


def _eye(co, sx):
    return math.hypot((sx * co.x - 0.034) / 0.025, (co.z - 1.697) / 0.016) if co.y < -0.02 and sx * co.x > 0 else 9.0


for sx in (1, -1):
    bmesh.ops.delete(_fb, geom=[f for f in _fb.faces if _eye(f.calc_center_median(), sx) < 1], context='FACES')
    rim = [e for e in _fb.edges if e.is_boundary and _eye(e.verts[0].co, sx) < 2.2]
    print('EYE_RIM', sx, len(rim))
    link = {}
    for e in rim:
        for v in e.verts:
            link.setdefault(v, []).append(e.other_vert(v))
    loop, prev = [rim[0].verts[0]], None
    while True:                                                      # 洞口排成一圈
        nxt = next(o for o in link[loop[-1]] if o is not prev)
        if nxt is loop[0]:
            break
        prev = loop[-1]
        loop.append(nxt)
    ring = set(loop)
    head_w = dict(loop[0][_dl].items())
    mid = sum((v.co for v in loop), Vector()) / len(loop)
    rows = [loop]
    for t in (0.25, 0.5, 0.75):                                      # 一圈一圈往中心收
        row = [_fb.verts.new(v.co.lerp(mid, t)) for v in loop]
        rows.append(row)
    tip = _fb.verts.new(mid)
    faces = []
    n_ = len(loop)
    for a_, b_ in zip(rows, rows[1:]):
        faces += [_fb.faces.new((a_[k], a_[(k + 1) % n_], b_[(k + 1) % n_], b_[k])) for k in range(n_)]
    faces += [_fb.faces.new((rows[-1][k], rows[-1][(k + 1) % n_], tip)) for k in range(n_)]
    soft = {v for r_ in rows for v in r_} | {tip}
    for v in soft - ring:
        for k, w in head_w.items():
            v[_dl][k] = w
    for f in faces:
        f.smooth = True
        f.material_index = 0
    # 補片與外圍一圈一起平滑，接縫才看不出來
    near = soft | {e.other_vert(v) for v in ring for e in v.link_edges}
    for _ in range(300):
        new = {v: sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges) for v in near}
        for v, c in new.items():
            v.co = v.co.lerp(c, 0.6 if v not in ring and v in soft else 0.0)
    # 眼窩本來就比眉骨凹：中間往前推，填成平順的弧面
    for v in soft:
        v.co.y -= 0.006 * max(0.0, 1 - _eye(v.co, sx) ** 2)
    for _ in range(3):
        new = {v: sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges) for v in near}
        for v, c in new.items():
            v.co = v.co.lerp(c, 0.5)
bmesh.ops.recalc_face_normals(_fb, faces=_fb.faces[:])
_fb.to_mesh(body.data)
_fb.free()
# 底模帶著原本的法線，形狀改了光影還是舊的（會看到眼皮的影子）：清掉改用新形狀算
for _ob in bpy.data.objects:
    if _ob.type == 'MESH' and 'custom_normal' in _ob.data.attributes:
        print('CLEAR_NORMAL', _ob.name)
        _ob.data.attributes.remove(_ob.data.attributes['custom_normal'])

# ---- 頭部尺寸 ----
head = [v.co.copy() for v in me.vertices if v.co.z > NECK_Z + 0.03 and abs(v.co.x) < NECK_HALF_W]
zt = max(p.z for p in head)
top = [p for p in head if p.z > zt - 0.12]
cx = sum(p.x for p in top) / len(top)
ymin = min(p.y for p in top); ymax = max(p.y for p in top)
xmin = min(p.x for p in top); xmax = max(p.x for p in top)
cy = (ymin + ymax) / 2
rx = (xmax - xmin) / 2
ry = (ymax - ymin) / 2

# ---- 帽子與頭盔：直接從頭皮複製一層往外推，外形才會貼合頭型（人物正面是 -Y）----
def shell_from_head(front_drop, back_drop, offset, smooth_n, widen=1.0, round_k=0.0):
    """取頭頂一圈以上的頭皮：帽緣在額頭處離頭頂 front_drop、後腦處離頭頂 back_drop"""
    sb = bmesh.new()
    sb.from_mesh(me)
    bmesh.ops.delete(sb, geom=[f for f in sb.faces if f.calc_center_median().z < NECK_Z + 0.03
                               or abs(f.calc_center_median().x) > NECK_HALF_W], context='FACES')
    zc = zt - (front_drop + back_drop) / 2
    k = (back_drop - front_drop) / (2 * ry)
    bmesh.ops.bisect_plane(sb, geom=sb.verts[:] + sb.edges[:] + sb.faces[:], plane_co=(0, cy, zc),
                           plane_no=(0, k, 1), clear_inner=True)
    rim = {v for e in sb.edges if e.is_boundary for v in e.verts}
    inner = [v for v in sb.verts if v not in rim]
    for _ in range(smooth_n):
        bmesh.ops.smooth_vert(sb, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    sb.normal_update()
    for v in sb.verts:
        v.co += v.normal * offset
        v.co.x = cx + (v.co.x - cx) * widen
    if round_k:
        # 往一顆橢球靠攏：硬殼不該跟著耳朵與頭骨的凹凸起伏
        ctr0 = Vector((cx, cy, zt - 0.105))
        rad = Vector((rx * 1.02 + offset, ry * 1.02 + offset, 0.105 + offset))
        for v in sb.verts:
            d = v.co - ctr0
            u = Vector((d.x / rad.x, d.y / rad.y, d.z / rad.z))
            if u.length > 1e-6:
                un = u.normalized()
                tgt = ctr0 + Vector((un.x * rad.x, un.y * rad.y, un.z * rad.z))
                v.co = v.co.lerp(tgt, round_k)
    return sb, zc, k


def add_brim(sb, rim_z, length, half_angle, droop):
    """帽舌：每個角度都從帽殼實際的表面長出去，兩端收窄貼回帽殼，才不會有縫或凸角"""
    from mathutils.bvhtree import BVHTree
    sb.normal_update()
    tree = BVHTree.FromBMesh(sb)
    n, m = 32, 7
    rows = [[] for _ in range(m + 1)]
    for i in range(n + 1):
        u = -1 + 2 * i / n
        t = math.radians(half_angle * u)
        d = Vector((math.sin(t), -math.cos(t), 0))
        root = None
        for up in (0.004, 0.008, 0.012, 0.018):                     # 帽緣正好在邊界上時往上找一點
            o = Vector((cx, cy, rim_z(cy + d.y * ry * 1.06) + up))
            hit = tree.ray_cast(o + d * 0.3, -d, 0.3)
            if hit[0]:
                root = hit[0]
                break
        reach = length * max(0.0, 1 - abs(u) ** 2.6) ** 0.75
        for j in range(m + 1):
            q = j / m
            p = root + d * (-0.004 + (reach + 0.004) * q)
            p.y -= 0.10 * reach * q * (1 - abs(u))                   # 正前方略尖一點，不是正圓
            p.z = rim_z(root.y) + 0.003 - (droop * u * u * 2 + 0.010) * q ** 1.5 * reach / length
            rows[j].append(sb.verts.new(p))
    for j in range(m):
        for i in range(n):
            f = sb.faces.new((rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]))
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
            f.smooth = True


# 比例依真實球員照片：帽緣在眉毛上方、蓋過耳朵上緣；前片挺起，比頭頂高出約 2.5 cm；帽舌約 7 cm、兩側下彎
cb, zc_c, k_c = shell_from_head(0.088, 0.125, 0.012, 3, widen=1.04, round_k=0.45)
for v in cb.verts:
    front = clamp01((cy + 0.2 * ry - v.co.y) / (1.2 * ry))            # 0＝後腦，1＝額頭
    up = clamp01((v.co.z - (zt - 0.09)) / 0.09)                       # 0＝帽緣，1＝帽頂
    bulge = front * math.sin(math.pi * min(1.0, up * 1.15)) * 0.5 + front * up * 0.5
    v.co.z += 0.024 * bulge
    v.co.y -= 0.012 * front * math.sin(math.pi * up)
# 帽緣先對齊同一個平面，才不會高低不平
for v in cb.verts:
    z_plane = zc_c - k_c * (v.co.y - cy)
    if v.is_boundary or v.co.z < z_plane:
        v.co.z = z_plane
# 耳朵上緣也被複製進來，會在帽緣留下小碎片：帽緣往上 2.5 cm 內收成平順的橢圓
for v in cb.verts:
    w = 1 - clamp01((v.co.z - (zc_c - k_c * (v.co.y - cy))) / 0.025)
    if w > 0:
        a_ = math.atan2((v.co.y - cy) / ry, (v.co.x - cx) / rx)
        v.co.x += (cx + math.cos(a_) * (rx * 1.04 + 0.013) - v.co.x) * w
        v.co.y += (cy + math.sin(a_) * (ry * 1.02 + 0.013) - v.co.y) * w
bmesh.ops.remove_doubles(cb, verts=cb.verts[:], dist=0.0015)
add_brim(cb, lambda y: zc_c - k_c * (y - cy), 0.070, 64, 0.016)
bmesh.ops.create_uvsphere(cb, u_segments=10, v_segments=6, radius=0.007,
                          matrix=Matrix.Translation((cx, cy - 0.01, zt + 0.016)))        # 帽頂的鈕扣
cap = skinned('Cap', cb, 'cap')
m_sol = cap.modifiers.new('Solidify', 'SOLIDIFY')
m_sol.thickness = 0.006
m_sol.offset = 1.0

# 比例依真實打者側面照：殼比頭皮高出約 3.5 cm，後腦與兩耳整圈包到耳垂高度，
# 只有臉的正面開口；帽舌短（約 5.5 cm）、在眉毛高度、略微朝下
hb = bmesh.new()
h_off = 0.028
h_ctr = Vector((cx, cy + 0.008, zt - 0.105))
bmesh.ops.create_uvsphere(hb, u_segments=40, v_segments=24, radius=1.0)
for v in hb.verts:
    v.co = Vector((h_ctr.x + v.co.x * (rx * 1.02 + h_off), h_ctr.y + v.co.y * (ry * 1.04 + h_off),
                   h_ctr.z + v.co.z * (0.105 + h_off)))
z_rim = zt - 0.185                    # 耳垂高度
z_brow = zt - 0.085                   # 眉毛上方
y_open = cy - 0.30 * ry               # 耳朵前緣：這條線以前是臉的開口
allg = lambda: hb.verts[:] + hb.edges[:] + hb.faces[:]
bmesh.ops.bisect_plane(hb, geom=allg(), plane_co=(0, 0, z_rim), plane_no=(0, 0, 1), clear_inner=True)
bmesh.ops.bisect_plane(hb, geom=allg(), plane_co=(0, 0, z_brow), plane_no=(0, 0, 1))
bmesh.ops.bisect_plane(hb, geom=allg(), plane_co=(0, y_open, z_rim), plane_no=(0, 1, 0.35))
opening = [f for f in hb.faces if f.calc_center_median().z < z_brow
           and (f.calc_center_median() - Vector((0, y_open, z_rim))).dot(Vector((0, 1, 0.35))) < 0]
bmesh.ops.delete(hb, geom=opening, context='FACES')
add_brim(hb, lambda y: z_brow, 0.052, 76, 0.012)
helmet = skinned('Helmet', hb, 'helmet')
sol = helmet.modifiers.new('Solidify', 'SOLIDIFY')
sol.thickness = 0.010
sol.offset = 1.0


# 帽縫、氣孔：貼在已加厚的外殼上
def solid_bvh(ob):
    from mathutils.bvhtree import BVHTree
    return BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())


bpy.context.view_layer.update()
_hc = Vector((cx, cy, zt - 0.09))
cap_detail = add_part('CapDetail', gear.cap_details(solid_bvh(cap), _hc, zt), ['seam', 'hole'], 'Head')
chest_parts.append(add_part('Mask', gear.face_mask(cx, cy, zt, rx, ry), ['mask', 'strap'], 'Head'))
helmet_detail = add_part('HelmetDetail', gear.helmet_details(solid_bvh(helmet), _hc), ['hole'], 'Head')


# ---- 號碼：文字轉網格後貼到身體表面，權重從身體轉移 ----
def number_decal(name, text, height, z_center, back, x_center=0.0):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.object.text_add()
    t = bpy.context.object
    t.data.body = text
    t.data.align_x = 'CENTER'
    t.data.align_y = 'CENTER'
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.object
    ob.name = name
    dm = ob.data
    zs = [v.co.y for v in dm.vertices]
    s = height / (max(zs) - min(zs))
    ymid = (max(zs) + min(zs)) / 2
    xs = [v.co.x for v in dm.vertices]
    xmid = (max(xs) + min(xs)) / 2
    # 文字原本躺在 XY 平面：立起來，正面朝 -Y（胸前）或 +Y（背後）
    for v in dm.vertices:
        lx = (v.co.x - xmid) * s
        lz = (v.co.y - ymid) * s
        v.co = Vector(((-lx if back else lx) + x_center, (0.6 if back else -0.6), z_center + lz))
    b2 = bmesh.new()
    b2.from_mesh(dm)
    bmesh.ops.triangulate(b2, faces=b2.faces[:])
    bmesh.ops.subdivide_edges(b2, edges=b2.edges[:], cuts=1, use_grid_fill=True)
    bmesh.ops.triangulate(b2, faces=b2.faces[:])
    b2.to_mesh(dm)
    b2.free()
    dm.materials.clear()
    dm.materials.append(MATS['number'])
    sw = ob.modifiers.new('Shrink', 'SHRINKWRAP')
    sw.target = jersey
    sw.wrap_method = 'PROJECT'
    sw.use_project_x = False
    sw.use_project_y = True
    sw.use_project_z = False
    sw.use_negative_direction = True
    sw.use_positive_direction = True
    sw.offset = 0.003
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier='Shrink')
    dt = ob.modifiers.new('Weights', 'DATA_TRANSFER')
    dt.object = jersey
    dt.use_vert_data = True
    dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'
    dt.layers_vgroup_select_dst = 'NAME'
    bpy.ops.object.datalayout_transfer(modifier='Weights')
    bpy.ops.object.modifier_apply(modifier='Weights')
    ob.parent = arm
    md = ob.modifiers.new('Armature', 'ARMATURE')
    md.object = arm
    for p in dm.polygons:
        p.use_smooth = True
    return ob


# ---- 布料法線貼圖（可平鋪的織紋）----
if fabric_out:
    n = 256
    u, v = np.meshgrid(np.arange(n), np.arange(n))
    period = 16
    hgt = 0.5 * np.sin(2 * np.pi * u / period) * np.cos(2 * np.pi * v / period)
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 0.08, (n, n))
    k = np.fft.fft2(noise)
    fx = np.fft.fftfreq(n)[None, :]; fy = np.fft.fftfreq(n)[:, None]
    noise = np.real(np.fft.ifft2(k * np.exp(-((fx ** 2 + fy ** 2) * 900))))
    hgt = hgt + noise * 6
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 1.6
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 1.6
    nz = np.ones_like(hgt)
    ln = np.sqrt(dx ** 2 + dy ** 2 + nz ** 2)
    rgba = np.stack([(-dx / ln) * 0.5 + 0.5, (-dy / ln) * 0.5 + 0.5, (nz / ln) * 0.5 + 0.5, np.ones_like(hgt)], -1)
    img = bpy.data.images.new('fabric_normal', n, n, alpha=False)
    img.pixels = rgba.astype(np.float32).ravel()
    img.file_format = 'JPEG'
    img.filepath_raw = fabric_out
    img.save()

bpy.ops.wm.save_as_mainfile(filepath=out + '.blend')

# ---- 預覽：rest 與數個極端姿勢，用來檢查破圖 ----
for e in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = e
        break
    except Exception:
        pass
scene.render.resolution_x = 520
scene.render.resolution_y = 720
w = bpy.data.worlds.new('w')
scene.world = w
try:
    w.use_nodes = True
except Exception:
    pass
bg = w.node_tree.nodes['Background']
bg.inputs[0].default_value = (0.55, 0.68, 0.80, 1)
bg.inputs[1].default_value = 0.7
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
sun.data.energy = 2.2
sun.rotation_euler = (math.radians(50), 0, math.radians(-35))
scene.collection.objects.link(sun)
bpy.ops.mesh.primitive_plane_add(size=30)
bpy.context.object.data.materials.append(mat('M_Ground', (0.20, 0.42, 0.16), 1.0))
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.lens = 70
ctr = Vector((0, 0, 0.95))


def shot(name, ang, r=5.4, h=0.25, target=None):
    if SHOTS is not None and name not in SHOTS:
        return
    c0 = target or ctr
    a = math.radians(ang)
    cam.location = (c0.x + r * math.cos(a), c0.y + r * math.sin(a), c0.z + h)
    d = c0 - cam.location
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{out}_{name}.png'
    bpy.ops.render.render(write_still=True)


def rot(bn, axis, deg):
    pb = arm.pose.bones[bn]
    piv = pb.matrix.to_translation()
    R = Matrix.Translation(piv) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-piv)
    pb.matrix = R @ pb.matrix
    bpy.context.view_layer.update()


def reset():
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.view_layer.update()


bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
cap.hide_render = cap_detail.hide_render = False
helmet.hide_render = helmet_detail.hide_render = True
mitt.hide_render = True
mitt_r.hide_render = True
for o in chest_parts:
    o.hide_render = True
shot('rest_front', -70)
shot('rest_back', 110)
shot('torso', -60, r=1.9, h=0.1, target=Vector((0, 0, 1.22)))
shot('legs', -60, r=2.6, h=0.2, target=Vector((0, 0, 0.5)))
mitt.hide_render = False
_mt = Vector((LS * 0.85, 0.03, 1.42))
shot('mitt_back', -60, r=0.95, h=0.75, target=_mt)
shot('mitt_palm', -60, r=0.95, h=-0.75, target=_mt)
mitt.hide_render = True
shot('shoe_front', -50, r=1.0, h=0.45, target=Vector((LS * 0.12, 0, 0.06)))
shot('shoe_side', -5, r=1.0, h=0.12, target=Vector((LS * 0.12, 0, 0.06)))
shot('belt', -75, r=1.0, h=0.05, target=Vector((0, 0, 1.05)))
shot('guard', -60, r=1.4, h=0.1, target=Vector((LS * 0.12, 0, 0.32)))
shot('face', -80, r=0.9, h=0.0, target=Vector((0, 0, 1.68)))
shot('head_cap', -55, r=1.25, h=0.05, target=Vector((0, 0, 1.66)))
shot('head_cap_side', 0, r=1.25, h=0.05, target=Vector((0, 0, 1.66)))
helmet.hide_render = helmet_detail.hide_render = False
cap.hide_render = cap_detail.hide_render = True
shot('head_helmet', -55, r=1.25, h=0.05, target=Vector((0, 0, 1.66)))
shot('head_helmet_side', 0, r=1.25, h=0.05, target=Vector((0, 0, 1.66)))
for o in chest_parts:
    o.hide_render = False
shot('catcher', -65, r=3.6, h=0.2, target=Vector((0, 0, 1.0)))
shot('mask', -50, r=1.25, h=0.05, target=Vector((0, 0, 1.62)))
for o in chest_parts:
    o.hide_render = True
helmet.hide_render = helmet_detail.hide_render = True
cap.hide_render = cap_detail.hide_render = False
# 姿勢 A：手臂放下、屈膝
rot('upperarm_l', 'Y', 65); rot('upperarm_r', 'Y', -65)
rot('lowerarm_l', 'Z', -70); rot('lowerarm_r', 'Z', 70)
rot('thigh_l', 'X', 35); rot('calf_l', 'X', -50)
shot('poseA_front', -65)
reset()
# 姿勢 B：揮棒式的髖肩分離（脊椎三節各扭 20 度）＋雙手往前
cap.hide_render = cap_detail.hide_render = True
helmet.hide_render = helmet_detail.hide_render = False
for b in ('spine_01', 'spine_02', 'spine_03'):
    rot(b, 'Z', 20)
rot('upperarm_l', 'Z', -75); rot('upperarm_r', 'Z', 70)
rot('thigh_l', 'X', 25); rot('calf_l', 'X', -35); rot('thigh_r', 'X', -15)
shot('poseB_front', -80)
shot('poseB_back', 100)
reset()
# 姿勢 C：投球式，一手高舉過頭、軀幹前傾、跨步
cap.hide_render = cap_detail.hide_render = False
helmet.hide_render = helmet_detail.hide_render = True
rot('spine_01', 'X', -20); rot('spine_02', 'X', -15)
rot('upperarm_r', 'Y', 70); rot('lowerarm_r', 'Y', 40)
rot('upperarm_l', 'Y', 50)
rot('thigh_l', 'X', 60); rot('calf_l', 'X', -40); rot('thigh_r', 'X', -30)
shot('poseC_front', -60)
shot('poseC_side', 0)
reset()
bpy.ops.object.mode_set(mode='OBJECT')
