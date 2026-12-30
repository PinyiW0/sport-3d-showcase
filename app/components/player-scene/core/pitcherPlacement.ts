/**
 * 把投手資料放到球場的投手丘上（純函式，three 座標、公尺）。
 *
 * 資料座標的原點與球場不同（投手資料的軸心腳在 y≈16.3 m，不是投手板的 18.44 m），所以要平移對位：
 * - 水平：軸心腳（投手投球手同側那隻腳）在出手前蹲踞階段的平均位置 → 投手板中心。整段動作只平移，不旋轉；
 *   只有在雙髖中點的位移主方向偏離 +Z（朝本壘）超過 45° 時，才繞軸心腳整段轉到 +Z（座標系不同時的保險）。
 * - 垂直：投手丘照職棒規則（見 MOUND）。每一幀依兩腳的水平位置算出地面高，
 *   取「最需要抬高」的那隻腳來定這一幀的垂直偏移，所以支撐腳剛好貼地、另一隻腳不會陷進斜坡；
 *   跨步腳落在斜坡上時，身體會跟著降到斜坡高度。
 */
import type { PoseFrameVec } from './types'
import { Vector3 } from 'three'

/**
 * 投手丘尺寸（公尺，美國職棒規則）；與 build_stadium.py 的 mound_height 一致，改一邊要改另一邊。
 * 丘的中心在投手板前緣往本壘 18 吋；丘頂平台寬 5 呎、深 34 吋。
 */
export const MOUND = {
  rubberZ: -18.44,
  centerZ: -17.983,
  baseRadius: 2.74,
  height: 0.254,
  top: { halfWidth: 0.762, frontZ: -18.29, backZ: -19.15 },
} as const

const L_HIP = 11
const R_HIP = 12
const L_ANKLE = 15
const R_ANKLE = 16
/** 蹲踞階段：取出手前前 25% 的幀估計軸心腳位置（之後軸心腳會被蹬離投手板往前拖） */
const PLANTED_FRACTION = 0.25
/** 位移主方向偏離 +Z 超過這個角度才整段轉向 */
const MAX_YAW_RAD = Math.PI / 4

/** 投手丘在 (x, z) 的地面高度：平台外沿離平台最近的方向直線降到圓邊（正前方剛好每呎降 1 吋），之外為 0 */
export function moundHeightAt(x: number, z: number): number {
  const qx = Math.min(Math.max(x, -MOUND.top.halfWidth), MOUND.top.halfWidth)
  const qz = Math.min(Math.max(z, MOUND.top.backZ), MOUND.top.frontZ)
  const dist = Math.hypot(x - qx, z - qz)
  if (dist < 1e-9)
    return MOUND.height
  // 從平台邊緣沿同一方向走到圓邊的距離
  const cz = qz - MOUND.centerZ
  const b = (qx * (x - qx) + cz * (z - qz)) / dist
  const reach = -b + Math.sqrt(b * b - (qx * qx + cz * cz - MOUND.baseRadius ** 2))
  return Math.max(0, MOUND.height * (1 - dist / reach))
}

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

/**
 * @param frames 已轉成 three 座標（公尺、y-up）的投手序列
 * @param pivotAnkle 軸心腳的 COCO 索引（左投為 15、右投為 16）
 * @param releaseMs 出手時間（毫秒）；未知時用整段
 * @param ankleHeightM 模型腳踝骨離鞋底的高度：腳踝要抬到「地面高 + 這個值」鞋底才貼地
 */
export function placePitcherFrames(
  frames: readonly PoseFrameVec[],
  pivotAnkle: number,
  releaseMs: number | null,
  ankleHeightM: number,
): PoseFrameVec[] {
  if (frames.length === 0)
    return []
  const before = frames.filter(f => releaseMs == null || f.timestampMs < releaseMs)
  const planted = (before.length > 0 ? before : [...frames]).slice(0, Math.max(1, Math.round(before.length * PLANTED_FRACTION)))
  const pivots = planted.map(f => f.points[pivotAnkle]).filter((p): p is Vector3 => p != null)
  if (pivots.length === 0)
    return frames.map(f => ({ timestampMs: f.timestampMs, points: f.points.map(p => p?.clone() ?? null) }))
  const pivot = new Vector3(mean(pivots.map(p => p.x)), 0, mean(pivots.map(p => p.z)))

  // 整段轉向：雙髖中點從頭到尾的水平位移方向
  const hipCenter = (f: PoseFrameVec): Vector3 | null => {
    const l = f.points[L_HIP]
    const r = f.points[R_HIP]
    return l && r ? l.clone().add(r).multiplyScalar(0.5) : null
  }
  const first = frames.map(hipCenter).find(p => p != null)
  const last = [...frames].reverse().map(hipCenter).find(p => p != null)
  let yaw = 0
  if (first && last) {
    const dx = last.x - first.x
    const dz = last.z - first.z
    if (Math.hypot(dx, dz) > 0.05) {
      // 把 (dx, dz) 轉到 +Z 要繞 y 軸轉的角度
      const angle = Math.atan2(dx, dz)
      if (Math.abs(angle) > MAX_YAW_RAD)
        yaw = -angle
    }
  }

  const cos = Math.cos(yaw)
  const sin = Math.sin(yaw)
  const placed = frames.map(f => ({
    timestampMs: f.timestampMs,
    points: f.points.map((p) => {
      if (!p)
        return null
      // 繞軸心腳轉 yaw，再平移到投手板中心
      const rx = p.x - pivot.x
      const rz = p.z - pivot.z
      return new Vector3(rx * cos + rz * sin, p.y, -rx * sin + rz * cos + MOUND.rubberZ)
    }),
  }))

  // 垂直：每幀依兩腳的地面高算偏移
  for (const f of placed) {
    let lift = -Infinity
    for (const idx of [L_ANKLE, R_ANKLE]) {
      const a = f.points[idx]
      if (a)
        lift = Math.max(lift, moundHeightAt(a.x, a.z) + ankleHeightM - a.y)
    }
    if (!Number.isFinite(lift))
      continue
    for (const p of f.points) {
      if (p)
        p.y += lift
    }
  }
  return placed
}
