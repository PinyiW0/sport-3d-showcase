/**
 * 游標指到的東西離鏡頭多深（純函式，公尺）。
 * 只拿球員的外框與地面來算，不對整個模型逐面檢查：滾輪每動一下就要算一次，逐面檢查會卡。
 */
import type { Box3, Ray } from 'three'
import { MathUtils, Plane, Vector3 } from 'three'

/** 指到看台或天空時用的深度上限：再遠的話滾一格就飛太多 */
const MAX_FOCUS_M = 45
const GROUND = new Plane(new Vector3(0, 1, 0), 0)

/** @returns 沿鏡頭正前方量的深度，注視點放在這個深度，縮放與旋轉就以那個距離為準 */
export function focusDepth(ray: Ray, forward: Vector3, boxes: readonly Box3[], maxDepth = MAX_FOCUS_M): number {
  const point = new Vector3()
  let nearest = Infinity
  for (const box of boxes) {
    if (ray.intersectBox(box, point))
      nearest = Math.min(nearest, point.distanceTo(ray.origin))
  }
  if (nearest === Infinity && ray.intersectPlane(GROUND, point))
    nearest = point.distanceTo(ray.origin)
  return aboveGround(Math.min(nearest * ray.direction.dot(forward), maxDepth), ray, forward)
}

/** 注視點不能落到地面下，不然鏡頭會被整個抬高或帶進地裡 */
function aboveGround(depth: number, ray: Ray, forward: Vector3): number {
  return forward.y < 0 ? Math.min(depth, ray.origin.y / -forward.y) : depth
}

/**
 * 旋轉要繞著多深的地方轉：按在球員身上就繞他；按在別處時繞前方最近的球員。
 * 不能用看台或天空的距離當支點，鏡頭會被甩到幾十公尺外。
 * maxDepth 是鏡頭離注視點的上限，支點更遠的話鏡頭會立刻被拉過去。
 * @returns 前方沒有球員時回傳 null（維持原本的支點）
 */
export function pivotDepth(ray: Ray, forward: Vector3, boxes: readonly Box3[], maxDepth: number): number | null {
  const point = new Vector3()
  const hits = boxes.filter(box => ray.intersectBox(box, point))
  const depths = (hits.length > 0 ? hits : boxes)
    .map(box => box.getCenter(point).sub(ray.origin).dot(forward))
    .filter(depth => depth > 0.5)
  return depths.length > 0 ? aboveGround(Math.min(...depths, maxDepth), ray, forward) : null
}

/** 俯視時畫面中心能移動的範圍（公尺）：球場中央，與往左右、前後各能移多遠 */
const FIELD_CENTER_Z = -48
const FIELD_HALF = { x: 85, z: 72 }

/**
 * 俯視像看地圖：畫面中心留在球場裡。拉得越高能移動的範圍越小，拉到最高時剛好置中、看到全場。
 * @returns 注視點要修正多少；鏡頭要跟著移同樣的距離
 */
export function mapShift(target: Vector3, height: number, maxHeight: number, nearReach = FIELD_HALF.z): Vector3 {
  const room = 1 - MathUtils.clamp(height / maxHeight, 0, 1)
  const [x, z] = [FIELD_HALF.x * room, FIELD_HALF.z * room]
  return new Vector3(
    MathUtils.clamp(target.x, -x, x) - target.x,
    0,
    MathUtils.clamp(target.z, FIELD_CENTER_Z - z, FIELD_CENTER_Z + nearReach * room) - target.z,
  )
}

/** 俯視起始中心在本壘後方很遠時，往後能移動的範圍要放寬到剛好到得了（給 mapShift 的 nearReach） */
export function mapNearReach(centerZ: number, height: number, maxHeight: number): number {
  return Math.max(FIELD_HALF.z, (centerZ - FIELD_CENTER_Z) / (1 - height / maxHeight))
}

/** 標籤要往畫面內移多少才不會被左右邊緣切到；x 與半寬都是畫面座標（-1 到 1）。離畫面太遠就不移，讓標籤留在畫面外 */
export function labelShift(x: number, halfWidth: number): number {
  const limit = 1 - halfWidth - 0.02
  if (Math.abs(x) > 1.3 || Math.abs(x) <= limit)
    return 0
  return Math.sign(x) * limit - x
}
