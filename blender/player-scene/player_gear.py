# 球員配件的形狀：手套、釘鞋、皮帶、護腿、鈕扣、帽縫。只負責產生 bmesh，綁骨與材質由 build_player_v2.py 處理。
# 座標與底模相同：公尺、z 朝上、人物正面是 -Y、T 字站姿掌心朝下。
import bpy, bmesh, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree


def smooth01(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def interp(table, t):
    """[(t, 值), ...] 的平滑內插"""
    if t <= table[0][0]:
        return table[0][1]
    for (t0, a), (t1, b) in zip(table, table[1:]):
        if t <= t1:
            return a + (b - a) * smooth01((t - t0) / (t1 - t0))
    return table[-1][1]


def curve_points(ctrl, n):
    """通過控制點的平滑曲線（Catmull-Rom），取 n+1 點"""
    P = [Vector(p) for p in ctrl]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    segs = len(P) - 3
    out = []
    for i in range(n + 1):
        u = i / n * segs
        k = min(int(u), segs - 1)
        t = u - k
        a, b, c, d = P[k:k + 4]
        out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out


def tube(bm, pts, radius, sides=6, mi=0, closed=False, flat=1.0, up=None):
    """沿著點列的管子；flat < 1 時壓扁成帶子，up 是帶子的法線方向"""
    rings = []
    n = len(pts)
    ref = Vector(up) if up is not None else None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i > 0 else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        d = (b - a).normalized()
        base = ref if ref is not None else (Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0)))
        side = d.cross(base).normalized()
        nor = side.cross(d).normalized()
        r = radius[i] if isinstance(radius, (list, tuple)) else radius
        rings.append([bm.verts.new(p + side * (r * math.cos(2 * math.pi * k / sides)) + nor * (r * flat * math.sin(2 * math.pi * k / sides)))
                      for k in range(sides)])
    for i in range(n if closed else n - 1):
        r0, r1 = rings[i], rings[(i + 1) % n]
        for k in range(sides):
            f = bm.faces.new((r0[k], r0[(k + 1) % sides], r1[(k + 1) % sides], r1[k]))
            f.material_index = mi
            f.smooth = True
    if not closed:
        for r in (rings[0], rings[-1]):
            bm.faces.new(r).material_index = mi


def blob(bm, c, r, sub=2):
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0, matrix=Matrix.Translation(c) @ Matrix.Diagonal((*r, 1)))


def chain(bm, pts, radii, squash=1.0):
    """一串密集的球，重建後會融成一根手指"""
    for i, p in enumerate(pts):
        t = i / (len(pts) - 1)
        r = interp(radii, t)
        blob(bm, p, (r, r, r * squash))


def fuse(bm, voxel, smooth, tris):
    """把重疊的形狀融成一張連續的表面，再減面"""
    m = bpy.data.meshes.new('tmp')
    bm.to_mesh(m)
    bm.free()
    ob = bpy.data.objects.new('tmp', m)
    bpy.context.scene.collection.objects.link(ob)
    r = ob.modifiers.new('r', 'REMESH')
    r.mode = 'VOXEL'
    r.voxel_size = voxel
    s = ob.modifiers.new('s', 'SMOOTH')
    s.factor = 0.5
    s.iterations = smooth
    bpy.context.view_layer.update()
    n = len(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) * 2
    d = ob.modifiers.new('d', 'DECIMATE')
    d.ratio = min(1.0, tris / max(n, 1))
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    out = bmesh.new()
    out.from_mesh(ob.evaluated_get(dg).data)
    bpy.data.objects.remove(ob, do_unlink=True)
    for f in out.faces:
        f.material_index = 0
        f.smooth = True
    return out


# ---------- 手套 ----------
# 材質順序：0 皮革、1 皮繩與滾邊、2 網檔與內裡
def glove(hand, sign):
    """左手（sign=+1，手往 +X 伸）的棒球手套；sign=-1 時鏡射成右手。hand 是手骨位置。"""
    H = Vector((abs(hand.x), hand.y, hand.z))
    ox, oy, oz = 0.7065, 0.0654, 1.4555                       # 下面的數字是量底模左手得到的，換算成相對手骨的位置

    def P(x, y, z):
        return Vector((H.x + x - ox, H.y + y - oy, H.z + z - oz))

    body = bmesh.new()
    # 四根指套：往外張開，指尖朝掌心（-Z）彎，四根彼此貼著形成一整面
    fingers = {
        'index': [P(.780, .006, 1.456), P(.870, -.018, 1.459), P(.955, -.034, 1.440), P(1.012, -.040, 1.396)],
        'middle': [P(.780, .046, 1.459), P(.885, .036, 1.464), P(.978, .026, 1.446), P(1.040, .022, 1.398)],
        'ring': [P(.775, .084, 1.459), P(.880, .092, 1.463), P(.968, .094, 1.445), P(1.028, .092, 1.398)],
        'pinky': [P(.768, .116, 1.454), P(.862, .142, 1.456), P(.940, .158, 1.438), P(.994, .164, 1.394)],
    }
    paths = {k: curve_points(v, 18) for k, v in fingers.items()}
    for k, pts in paths.items():
        chain(body, pts, [(0, .026), (.5, .0275), (.85, .0265), (1, .021)], 0.80)
    # 指套之間補一層皮，手套正面才是連續的一片
    names = list(paths)
    for a, b in zip(names, names[1:]):
        for i in range(0, 15):
            for v in (.35, .65):
                blob(body, paths[a][i].lerp(paths[b][i], v) + Vector((0, 0, -.004)), (.017, .017, .015), 1)
    for pts in paths.values():                                       # 掌心側再墊一層，真手的手指才不會穿出來
        for p in pts[0:14]:
            blob(body, p + Vector((0, 0, -.016)), (.021, .023, .014), 1)
    thumb = curve_points([P(.734, .022, 1.436), P(.796, -.020, 1.404), P(.868, -.070, 1.368), P(.934, -.112, 1.340)], 18)
    chain(body, thumb, [(0, .029), (.5, .031), (.85, .029), (1, .022)])
    # 手掌：上下兩層把手完全包住，靠掌心側的外圍再墊高一圈，中間自然凹成球袋
    for i in range(9):
        for j in range(7):
            x, y = .722 + i * .0145, -.004 + j * .022
            blob(body, P(x, y, 1.461), (.020, .020, .017), 1)
            blob(body, P(x, y, 1.431), (.020, .020, .014), 1)
    heel = curve_points([P(.758, -.014, 1.396), P(.728, .022, 1.402), P(.722, .066, 1.404), P(.734, .114, 1.404), P(.780, .148, 1.404), P(.850, .162, 1.408)], 20)
    chain(body, heel, [(0, .026), (.5, .026), (1, .021)])
    leather = fuse(body, 0.0044, 6, 3000)

    # 網檔：拇指與食指之間，五條直帶配三條橫帶，中間往後凹
    def web_point(u, v):
        a = thumb[7].lerp(thumb[17], u)
        b = paths['index'][6].lerp(paths['index'][17], u)
        p = a.lerp(b, v)
        p.z += .010 * math.sin(math.pi * v)
        p.x += .016 * math.sin(math.pi * v) * u
        return p

    nor = (web_point(.6, .5) - web_point(.4, .5)).cross(web_point(.5, .6) - web_point(.5, .4)).normalized()
    for i in range(5):
        u = .12 + i * .21
        tube(leather, [web_point(u, v / 8) for v in range(9)], .0105, 6, 2, flat=.32, up=nor)
    for v in (.27, .5, .73):
        tube(leather, [web_point(.06 + .94 * k / 6, v) + nor * .0025 for k in range(7)], .0062, 6, 2, flat=.4, up=nor)
    tube(leather, [web_point(1.0, v / 10) for v in range(11)], .0062, 7, 1)               # 網檔上緣的皮繩

    # 皮繩：串過四根指尖、指背的縫線、掌根一排交叉繩
    tips = [paths[k][15] for k in ('index', 'middle', 'ring', 'pinky')]
    way = [tips[0] + Vector((0, -.022, .010))]
    for a, b in zip(tips, tips[1:]):
        way += [a + Vector((.004, 0, .0225)), (a + b) / 2 + Vector((.002, 0, .0215))]
    way += [tips[3] + Vector((.004, 0, .0225)), tips[3] + Vector((0, .022, .008))]
    lace = curve_points(way, 40)
    tube(leather, lace, .0028, 5, 1)
    for k in paths:
        tube(leather, [p + Vector((0, 0, .0218)) for p in paths[k][3:15]], .0016, 4, 1)
    for a, b in (('index', 'middle'), ('middle', 'ring'), ('ring', 'pinky')):
        for idx in (10, 13):
            m0, m1 = paths[a][idx], paths[b][idx]
            tube(leather, curve_points([m0 + Vector((0, .008, -.029)), (m0 + m1) / 2 + Vector((0, 0, -.0285)), m1 + Vector((0, -.008, -.029))], 4), .0024, 5, 1)
    for i in range(2, 18, 2):
        p, q = heel[i], heel[i + 2]
        tube(leather, [p + Vector((-.010, 0, -.0235)), (p + q) / 2 + Vector((.000, 0, -.0275)), q + Vector((.010, 0, -.0235))], .0023, 5, 1)

    # 腕口：深色內裡、滾邊、繞手腕的扣帶與扣片
    def cuff(x, ry, rz, n=28):
        return [P(x, .066 + ry * math.cos(2 * math.pi * k / n), 1.449 + rz * math.sin(2 * math.pi * k / n)) for k in range(n)]
    tube(leather, cuff(.718, .052, .040), .0065, 6, 1, closed=True)
    tube(leather, cuff(.702, .050, .038), .0145, 8, 0, closed=True, flat=.45, up=None)
    tube(leather, cuff(.687, .048, .036), .0055, 6, 1, closed=True)
    blob(leather, P(.702, .066, 1.449 + .045), (.015, .021, .0065), 2)
    if sign < 0:
        for v in leather.verts:
            v.co.x = -v.co.x
        bmesh.ops.reverse_faces(leather, faces=leather.faces[:])
    return leather


# ---------- 釘鞋 ----------
# 材質順序：0 鞋面、1 中底、2 外底與鞋釘、3 飾條、4 鞋帶、5 鞋舌與鞋口
HEEL_Y, TOE_Y, SHOE_CX = 0.146, -0.160, 0.127
INNER = [(0, .008), (.03, .022), (.12, .033), (.30, .032), (.45, .033), (.62, .043), (.76, .045), (.88, .036), (.96, .021), (1, .004)]
OUTER = [(0, .008), (.03, .022), (.12, .034), (.30, .037), (.45, .042), (.62, .049), (.76, .046), (.88, .034), (.96, .019), (1, .004)]
TOP = [(0, .098), (.03, .114), (.10, .122), (.22, .117), (.34, .116), (.44, .103), (.56, .083), (.70, .066), (.82, .057), (.92, .047), (.98, .037), (1, .030)]
SOLE_TOP = .027


def shoe_xy(t, s):
    """t：0 腳跟到 1 腳尖；s：-1 內側到 +1 外側"""
    w = interp(OUTER, t) * s if s > 0 else interp(INNER, t) * s
    bend = .006 * math.sin(math.pi * t)                           # 鞋型往內側微彎
    return SHOE_CX + w - bend, HEEL_Y + (TOE_Y - HEEL_Y) * t


def shoe_top(t, a):
    """鞋面上一點；a：0 內側底、0.5 正上方、1 外側底"""
    th = math.pi * a
    c, s = -math.cos(th), math.sin(th)
    x, y = shoe_xy(t, math.copysign(abs(c) ** .72, c))
    return Vector((x, y, SOLE_TOP - .004 + (interp(TOP, t) - SOLE_TOP + .004) * abs(s) ** .82))


def shoe(sign):
    bm = bmesh.new()
    NT, NA = 34, 18
    ts = [smooth01(i / NT) * .55 + (i / NT) * .45 for i in range(NT + 1)]
    grid = [[bm.verts.new(shoe_top(t, k / NA)) for k in range(NA + 1)] for t in ts]
    for i in range(NT):
        for k in range(NA):
            f = bm.faces.new((grid[i][k], grid[i][k + 1], grid[i + 1][k + 1], grid[i + 1][k]))
            f.smooth = True
            t, a = (ts[i] + ts[i + 1]) / 2, (k + .5) / NA
            side = abs(a - .5) * 2                                 # 0 正上方、1 鞋底邊
            mi = 0
            if .34 < t < .66 and side < .26:
                mi = 5                                             # 鞋舌
            elif t < .10 and side > .35:
                mi = 3                                             # 後跟片
            f.material_index = mi
    # 側邊兩條斜飾、鞋頭護片的壓邊
    for t0 in (.40, .47):
        for m in (1, -1):
            pts = [shoe_top(t0 + .10 * j / 7, .5 + m * (.19 + .27 * j / 7)) for j in range(8)]
            out = Vector((m, 0, .35))
            tube(bm, [p + out.normalized() * .0006 for p in pts], [.0062 - .0004 * j for j in range(8)], 6, 3, flat=.35, up=out)
    tube(bm, [shoe_top(.80 + .05 * abs(a - .5) * 2, a) for a in [.04 + .92 * j / 16 for j in range(17)]], .0020, 5, 3)
    # 中底與外底：沿鞋型外擴一點的兩層
    def slab(z0, z1, grow, mi):
        rings = []
        for z in (z0, z1):
            loop = []
            for s, seq in ((1, ts), (-1, ts[::-1])):
                for t in seq:
                    x, y = shoe_xy(t, s)
                    cy = (HEEL_Y + TOE_Y) / 2
                    rise = .006 * smooth01((t - .82) / .18)        # 鞋頭微翹
                    loop.append(bm.verts.new((x + grow * s, y + (grow if y > cy else -grow) * (abs(y - cy) / .15) ** 3, z + rise)))
            rings.append(loop)
        n = len(rings[0])
        for k in range(n):
            f = bm.faces.new((rings[0][k], rings[0][(k + 1) % n], rings[1][(k + 1) % n], rings[1][k]))
            f.material_index = mi
            f.smooth = True
        for r in rings:
            bm.faces.new(r).material_index = mi
    slab(.0135, SOLE_TOP, .0035, 1)
    slab(.0085, .0140, .0020, 2)
    # 鞋釘：前掌六支、後跟三支
    for t, s in ((.60, -.72), (.60, .72), (.74, -.78), (.74, .78), (.88, -.5), (.88, .5), (.06, 0), (.18, -.62), (.18, .62)):
        x, y = shoe_xy(t, s)
        bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=.0040, radius2=.0085, depth=.010,
                              matrix=Matrix.Translation((x, y, .0052)))
    for f in bm.faces:
        if f.calc_center_median().z < .0112 and f.material_index == 0:
            f.material_index = 2
    # 鞋口滾邊、往前翹的鞋舌、鞋帶與蝴蝶結
    rim = []
    for k in range(24):
        a = 2 * math.pi * k / 24
        y = .088 + .048 * math.sin(a)
        t = (HEEL_Y - y) / (HEEL_Y - TOE_Y)
        rim.append(Vector((SHOE_CX - .001 + .033 * math.cos(a), y, interp(TOP, t) - .006 - .006 * abs(math.cos(a)))))      # 貼著鞋面的高度走
    tube(bm, rim, .0065, 7, 5, closed=True)
    tube(bm, [shoe_top(t, .5) + Vector((0, 0, dz)) for t, dz in ((.52, .002), (.44, .004), (.37, .010), (.32, .020))], [.016, .019, .020, .018], 8, 5,
         flat=.28, up=(0, -.5, 1))
    rows = [.385, .43, .475, .52, .565, .61]
    eyelets = []
    for t in rows:
        L, R = shoe_top(t, .36), shoe_top(t, .64)
        M = shoe_top(t, .5)
        up = Vector((0, -.35, 1)).normalized() * .0045
        eyelets.append((L + up * .5, R + up * .5, M + up * 1.3))
        tube(bm, curve_points([L + up * .2, M + up * 1.3, R + up * .2], 6), .0026, 5, 4, flat=.7, up=(0, -.35, 1))
    for (l0, r0, m0), (l1, r1, m1) in zip(eyelets, eyelets[1:]):
        tube(bm, curve_points([l0, (m0 + m1) / 2 + Vector((0, 0, .001)), r1], 5), .0022, 5, 4)
        tube(bm, curve_points([r0, (m0 + m1) / 2 + Vector((0, 0, .003)), l1], 5), .0022, 5, 4)
    knot = eyelets[0][2] + Vector((0, 0, .004))
    for s in (1, -1):
        tube(bm, curve_points([knot, knot + Vector((s * .016, -.004, .006)), knot + Vector((s * .026, -.012, -.004)), knot + Vector((s * .012, -.010, -.002)), knot], 10), .0020, 5, 4)
    if sign < 0:
        for v in bm.verts:
            v.co.x = -v.co.x
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def ball_weight(co):
    """腳掌前端骨頭的權重：前掌彎曲處前後 3 公分內平滑過渡"""
    return smooth01((-.022 - co.y) / .055)


# ---------- 繞身體一圈的帶狀配件 ----------
def bvh_of(objs):
    verts, polys = [], []
    for ob in objs:
        base = len(verts)
        verts += [v.co.copy() for v in ob.data.vertices]
        polys += [[base + i for i in p.vertices] for p in ob.data.polygons]
    return BVHTree.FromPolygons(verts, polys)


def ring_radii(bvh, center, axis_x, axis_y, n, reach=.4, passes=3):
    """從外往中心射線，量每個角度的表面半徑，再沿圓周平滑"""
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        d = axis_x * math.cos(a) + axis_y * math.sin(a)
        hit = bvh.ray_cast(center + d * reach, -d, reach)
        out.append((hit[0] - center).length if hit[0] else None)
    known = [r for r in out if r]
    out = [r if r else sum(known) / max(len(known), 1) for r in out]
    for _ in range(passes):
        out = [max(out[k], (out[k - 1] + out[k] * 2 + out[(k + 1) % n]) / 4) for k in range(n)]
    return out


def band(bm, rows, mi, closed=True, thick=.004):
    """rows：由上到下，每列是 [(中心, 方向, 半徑), ...]；做成有厚度的帶子"""
    layers = []
    for extra in (0.0, -thick):
        layers.append([[bm.verts.new(c + d * (r + extra)) for c, d, r in row] for row in rows])
    n = len(rows[0])
    span = range(n if closed else n - 1)

    def quad(a, b, c, d):
        f = bm.faces.new((a, b, c, d))
        f.material_index = mi
        f.smooth = True
    for L in layers:
        for i in range(len(rows) - 1):
            for k in span:
                quad(L[i][k], L[i][(k + 1) % n], L[i + 1][(k + 1) % n], L[i + 1][k])
    for i in (0, len(rows) - 1):
        for k in span:
            quad(layers[0][i][k], layers[0][i][(k + 1) % n], layers[1][i][(k + 1) % n], layers[1][i][k])
    if not closed:
        for k in (0, n - 1):
            for i in range(len(rows) - 1):
                quad(layers[0][i][k], layers[0][i + 1][k], layers[1][i + 1][k], layers[1][i][k])


def slab_on(bm, p, normal, up, size, mi):
    """貼在表面上的小方塊：size = (寬, 高, 厚)"""
    n = normal.normalized()
    side = up.cross(n).normalized()
    u = n.cross(side)
    m = Matrix((side, u, n)).transposed().to_4x4()
    m.translation = p
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m @ Matrix.Diagonal((*size, 1)))
    for f in {f for v in ret['verts'] for f in v.link_faces}:
        f.material_index = mi


def disc_on(bm, p, normal, r, depth, mi, segments=12):
    q = normal.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    q.translation = p
    ret = bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r, radius2=r * .85, depth=depth, matrix=q)
    for f in {f for v in ret['verts'] for f in v.link_faces}:
        f.material_index = mi


# 材質順序：0 皮帶、1 帶扣、2 褲耳
def belt(bvh, z, cy):
    bm = bmesh.new()
    X, Y = Vector((1, 0, 0)), Vector((0, 1, 0))
    n = 72
    zs = (z + .020, z + .017, z - .017, z - .020)
    rad = [ring_radii(bvh, Vector((0, cy, h)), X, Y, n, passes=6) for h in (z + .018, z, z - .018)]
    R = [max(r[k] for r in rad) + .005 for k in range(n)]
    dirs = [X * math.cos(2 * math.pi * k / n) + Y * math.sin(2 * math.pi * k / n) for k in range(n)]
    band(bm, [[(Vector((0, cy, h)), dirs[k], R[k] + (0 if j in (1, 2) else -.0015)) for k in range(n)] for j, h in enumerate(zs)], 0, thick=.006)

    def at(deg, extra):
        k = int(round((deg % 360) / 360 * n)) % n
        return Vector((0, cy, z)) + dirs[k] * (R[k] + extra), dirs[k]
    up = Vector((0, 0, 1))
    for deg in (300, 335, 25, 70, 110, 155, 205, 240):            # 褲耳，前方 270 度留給帶扣
        p, d = at(deg, .002)
        slab_on(bm, p, d, up, (.011, .054, .005), 2)
    p, d = at(270, .003)
    for dx in (-.021, .021):
        slab_on(bm, p + X * dx, d, up, (.006, .040, .006), 1)
    for dz in (-.017, .017):
        slab_on(bm, p + up * dz, d, up, (.048, .006, .006), 1)
    slab_on(bm, p + d * .002 + X * .004, d, up, (.034, .004, .004), 1)
    p, d = at(287, .0025)
    slab_on(bm, p, d, up, (.010, .044, .005), 0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


# 材質順序：0 護具殼、1 綁帶與襯墊
def leg_guard(bvh, sign, z_top, z_bot, center_at):
    """前腳護腿：正面一片有三道脊的硬殼，後面兩條綁帶"""
    bm = bmesh.new()
    X, Y = Vector((sign, 0, 0)), Vector((0, 1, 0))
    n = 48
    rows, pads = [], []
    H = 14
    arc = [k for k in range(n) if 180 + 14 <= 360 * k / n <= 360 - 14]     # 正面（-Y）與外側
    for i in range(H + 1):
        t = i / H
        z = z_top + (z_bot - z_top) * t
        c = center_at(z)
        R = ring_radii(bvh, c, X, Y, n, reach=.13)
        row, pad = [], []
        for k in arc:
            a = 2 * math.pi * k / n
            d = X * math.cos(a) + Y * math.sin(a)
            u = (360 * k / n - 195) / 150                              # 0 到 1 橫過正面
            ridge = .009 * max(0, 1 - abs(u - .5) / .13) - (.004 if i in (4, 9) else 0)
            tip = .5 - abs(u - .5)
            edge = .010 * smooth01((.10 - tip) / .10)
            lift = .014 + ridge - edge + .006 * smooth01((.12 - t) / .12)
            cz = c + Vector((0, 0, (.030 * (1 - (abs(u - .5) * 2) ** 2)) * (1 - t) - .012 * (1 - (abs(u - .5) * 2) ** 2) * t))
            row.append((cz, d, R[k] + lift))
            pad.append((cz, d, R[k] + lift - .006))
        rows.append(row)
        pads.append(pad)
    band(bm, rows, 0, closed=False, thick=.005)
    band(bm, pads, 1, closed=False, thick=.009)
    for t in (.20, .72):
        z = z_top + (z_bot - z_top) * t
        c = center_at(z)
        R = ring_radii(bvh, c, X, Y, n, reach=.13, passes=8)
        back = [k % n for k in range(int(n * 350 / 360), n + int(n * 192 / 360))]
        strap = []
        for h in (.013, .010, -.010, -.013):
            strap.append([(c + Vector((0, 0, h)), X * math.cos(2 * math.pi * k / n) + Y * math.sin(2 * math.pi * k / n), R[k] + .009) for k in back])
        band(bm, strap, 1, closed=False, thick=.005)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


# 材質順序：0 護具殼、1 綁帶與襯墊
def chest_guard(bvh, z_top, z_bot, cy):
    """捕手護胸：正面一片分成幾格的厚墊，上緣在領口留弧度、下緣收圓，背後一條橫帶"""
    bm = bmesh.new()
    X, Y = Vector((1, 0, 0)), Vector((0, 1, 0))
    n, H = 72, 26
    arc = [k for k in range(n) if 202 <= 360 * k / n <= 338]
    rows, pads = [], []
    for i in range(H + 1):
        t = i / H
        row, pad = [], []
        for k in arc:
            a = 2 * math.pi * k / n
            d = X * math.cos(a) + Y * math.sin(a)
            u = (360 * k / n - 270) / 68                               # -1 到 1 橫過胸口
            top = z_top - .075 * max(0, 1 - (abs(u) / .55) ** 2) - .05 * max(0, abs(u) - .7) / .3
            bot = z_bot + .10 * abs(u) ** 2.2
            z = top + (bot - top) * t
            hit = bvh.ray_cast(Vector((0, cy, z)) + d * .4, -d, .4)
            r = (hit[0] - Vector((0, cy, z))).length if hit[0] else None
            seam = .007 * smooth01(1 - min((t * 6) % 1, 1 - (t * 6) % 1) / .16) if .05 < t < .95 else 0
            mid = .006 * smooth01(1 - abs(abs(u) - .42) / .07)
            edge = .014 * smooth01((.10 - min(t, 1 - t, (1 - abs(u)) * .5)) / .10)
            row.append([Vector((0, cy, z)), d, r, .030 - seam - mid - edge])
        known = [c[2] for c in row if c[2]]
        rs = [c[2] or sum(known) / max(len(known), 1) for c in row]
        for _ in range(4):
            rs = [max(rs[k], (rs[max(k - 1, 0)] + 2 * rs[k] + rs[min(k + 1, len(rs) - 1)]) / 4) for k in range(len(rs))]
        rows.append([(c[0], c[1], r + c[3]) for c, r in zip(row, rs)])
        pads.append([(c[0], c[1], r + c[3] - .010) for c, r in zip(row, rs)])
    band(bm, rows, 0, closed=False, thick=.008)
    band(bm, pads, 1, closed=False, thick=.010)
    z = z_bot + .17
    c = Vector((0, cy, z))
    R = ring_radii(bvh, c, X, Y, n, passes=6)
    back = [k % n for k in range(int(n * 332 / 360), n + int(n * 208 / 360) + 1)]
    band(bm, [[(c + Vector((0, 0, h)), X * math.cos(2 * math.pi * k / n) + Y * math.sin(2 * math.pi * k / n), R[k] + .008) for k in back]
              for h in (.016, .013, -.013, -.016)], 1, closed=False, thick=.005)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def face_mask(cx, cy, zt, rx, ry):
    """捕手的面罩：外框一圈粗管，中間橫桿四條、直桿兩條。材質 0 鐵框、1 襯墊"""
    bm = bmesh.new()
    top, bot = zt - .098, zt - .250

    def at(deg, z, out=0.0):
        a = math.radians(deg)
        t = (top - z) / (top - bot)
        belly = .012 * math.sin(math.pi * min(max(t, 0), 1)) - .010 * max(t, 0) ** 3
        return Vector((cx + (rx + .030 + belly + out) * math.sin(a), cy - (ry + .040 + belly + out) * math.cos(a), z))
    half = lambda t: 66 - 22 * t ** 2
    ring = [at(-half(0) + 2 * half(0) * i / 12, top) for i in range(13)]
    ring += [at(half(i / 8), top + (bot - top) * i / 8) for i in range(1, 9)]
    ring += [at(half(1) - 2 * half(1) * i / 10, bot) for i in range(1, 11)]
    ring += [at(-half(1 - i / 8), bot + (top - bot) * i / 8) for i in range(1, 8)]
    tube(bm, ring, .0075, 8, 0, closed=True)
    pad = [p + (Vector((cx, cy, p.z)) - p).normalized() * .013 for p in ring]
    tube(bm, pad, .011, 8, 1, closed=True)
    for t in (.24, .50, .74):
        z = top + (bot - top) * t
        h = half(t)
        tube(bm, [at(-h + 2 * h * i / 14, z, .003) for i in range(15)], .0042, 6, 0)
    for deg in (-17, 17):
        tube(bm, [at(deg * (1 + .25 * i / 10), top + (bot - top) * i / 10, .004) for i in range(11)], .0042, 6, 0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def glove_cuff(bvh, x, center_y, center_z, sign):
    """打擊手套的腕帶：繞手腕一圈，手背有一片扣片。材質 0 腕帶、1 扣片"""
    bm = bmesh.new()
    Y, Z = Vector((0, 1, 0)), Vector((0, 0, 1))
    n = 28
    rows = []
    for dx in (-.020, -.017, -.006, .006, .017, .020):
        c = Vector((sign * (x + dx), center_y, center_z))
        R = ring_radii(bvh, c, Y, Z, n, reach=.12, passes=4)
        rows.append([(c, Y * math.cos(2 * math.pi * k / n) + Z * math.sin(2 * math.pi * k / n), R[k] + .009) for k in range(n)])
    band(bm, rows, 0, thick=.007)
    c, d, r = rows[2][n // 4]
    slab_on(bm, Vector((sign * x, center_y, center_z)) + Z * (r + .001), Z, Vector((1, 0, 0)), (.030, .020, .004), 1)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def jersey_buttons(bvh, z_top, z_bot, count=6):
    bm = bmesh.new()
    for i in range(count):
        z = z_top + (z_bot - z_top) * i / (count - 1)
        hit = bvh.ray_cast(Vector((0, -.6, z)), Vector((0, 1, 0)), 1.0)
        if hit[0]:
            nor = hit[1] if hit[1].y < 0 else -hit[1]
            disc_on(bm, hit[0] + nor * .0015, nor, .0060, .0035, 0)
    return bm


def cap_details(bvh, center, top):
    """球帽：六條車縫線與六個透氣孔。材質 0 縫線、1 氣孔"""
    bm = bmesh.new()
    for k in range(6):
        a = math.radians(30 + 60 * k)
        line = []
        for j in range(1, 12):
            e = math.radians(86 - j * 7.0)
            d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
            hit = bvh.ray_cast(center + d * .4, -d, .4)
            if hit[0]:
                line.append(hit[0] + d * .0006)
        if len(line) > 3:
            tube(bm, line, .0013, 4, 0)
        a += math.radians(30)
        d = Vector((math.cos(a) * math.cos(.85), math.sin(a) * math.cos(.85), math.sin(.85)))
        hit = bvh.ray_cast(center + d * .4, -d, .4)
        if hit[0]:
            disc_on(bm, hit[0] + d * .0004, d, .0036, .0016, 1, 8)
    return bm


def helmet_details(bvh, center):
    """頭盔：頂部與兩側的透氣孔、耳孔。材質 0 深色孔"""
    bm = bmesh.new()

    def hole(az, el, r, stretch=1.0):
        a, e = math.radians(az), math.radians(el)
        d = Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
        hit = bvh.ray_cast(center + d * .4, -d, .4)
        if not hit[0]:
            return
        q = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        q.translation = hit[0] + d * .0004
        bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=r, radius2=r * .9, depth=.0016, matrix=q @ Matrix.Diagonal((1, stretch, 1, 1)))
    for s in (1, -1):
        base = 0 if s > 0 else 180
        hole(base, -14, .0095)
        for az in (24, 48):
            hole(base + s * az, 34, .0052, 2.1)
        hole(base - s * 34, 38, .0052, 2.1)
    return bm
