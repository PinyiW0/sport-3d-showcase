/** 視角清單、鏡頭範圍與各視角的起始位置 */

export const VIEW_NAMES = ['catcher', 'firstBase', 'thirdBase', 'top', 'pitcher', 'batterClose', 'pitcherClose'] as const

export type ViewName = (typeof VIEW_NAMES)[number]

export const CAMERA_LIMITS = {
  minDistance: 1.2,
  maxDistance: 60,
  /** 鏡頭最低高度；投手丘附近要更高，才不會鑽進丘面 */
  cameraMinY: 0.3,
  cameraMinYOnMound: 0.6,
  moundNearRadius: 4,
  /** 往後縮放時鏡頭最高到這裡 */
  maxHeight: 45,
  /** 水平範圍：離原點不超過 95 m、本壘後方（+Z）不超過 15 m */
  maxHorizontal: 95,
  maxBehindHome: 15,
  /** 俯視最高到這裡：剛好看到整座球場 */
  mapMaxHeight: 365,
}

/**
 * 預設鏡頭：位置與注視點（公尺）。全部在牆內（界外側牆約在邊線外 9–16 m、後擋牆在本壘後約 17 m），
 * 離地 1.5–3 m（俯視除外）。俯視的位置刻意偏離正上方，避免與相機 up 向量平行
 */
export const DEFAULT_FOV = 40

/** 各視角的構圖是照這個寬高比擺的 */
const FRAMED_ASPECT = 1.3

/** 畫布比較窄（手機直立）時放寬視野，左右看得到的範圍才不會變少 */
export function fitFov(fov: number, aspect: number): number {
  if (aspect >= FRAMED_ASPECT)
    return fov
  return Math.atan(Math.tan(fov * Math.PI / 360) * FRAMED_ASPECT / aspect) * 360 / Math.PI
}

export const VIEW_PRESETS: Record<ViewName, { position: [number, number, number], target: [number, number, number], fov?: number }> = {
  catcher: { position: [0, 2.2, 5.5], target: [0, 1.2, -9] },
  firstBase: { position: [9, 2.3, 3.5], target: [-1, 1.1, -6.5] },
  thirdBase: { position: [-9, 2.3, 3.5], target: [1, 1.1, -6.5] },
  top: { position: [0, 76, -16], target: [0, 0, -21] },
  // 像轉播一樣從中外野用長鏡頭拍：投手和打者的大小才不會差太多
  pitcher: { position: [-2.5, 3.2, -38], target: [-0.3, 1.1, 0], fov: 17 },
  // 從打者正面拍（右打者站三壘側）；左打者由 setView 左右對調
  batterClose: { position: [2.5, 1.45, -2.9], target: [-0.35, 1.08, -0.3] },
  // 投手擺在畫面偏右：左下角是投球數據卡，才不會蓋住跨步的腳
  pitcherClose: { position: [3.84, 1.5, -14.18], target: [-0.36, 1.2, -17.78] },
}

/**
 * 俯視的起始鏡頭：平常看整個內野，落點在畫面外時才拉高到看得見落點。
 * @param landing 落點（three 座標、公尺）；沒有落點時為 null
 */
export function mapPreset(landing: { x: number, z: number } | null, aspect: number): { position: [number, number, number], target: [number, number, number] } {
  const { position, target } = VIEW_PRESETS.top
  const half = position[1] * Math.tan(DEFAULT_FOV * Math.PI / 360)
  if (!landing)
    return { position, target }
  const margin = half * 0.25
  const far = Math.min(target[2] - half, landing.z - margin)
  const near = Math.max(target[2] + half, landing.z + margin)
  const size = Math.max((near - far) / 2, (Math.abs(landing.x) + margin) / Math.max(aspect, FRAMED_ASPECT))
  const ratio = size / half
  if (ratio <= 1)
    return { position, target }
  const centerZ = (near + far) / 2
  return { position: [0, position[1] * ratio, centerZ + (position[2] - target[2]) * ratio], target: [0, 0, centerZ] }
}

/** 後擋牆在本壘後約 17 m，界外側牆最遠約在邊線外 16 m */
const BACKSTOP_M = 17
const SIDE_WALL_M = 16

/** 要不要顯示落點的距離標籤：投手近景會蓋住投手；落點在看台裡時，只有俯視看得到落點 */
export function showsLandingLabel(view: ViewName, landing: { x: number, z: number }): boolean {
  if (view === 'top')
    return true
  const outsideLine = (Math.abs(landing.x) + landing.z) / Math.SQRT2
  return view !== 'pitcherClose' && landing.z < BACKSTOP_M && outsideLine < SIDE_WALL_M
}
