import type { Vector3 } from 'three'

/** 一幀的關節位置（資料原始座標：cm、z-up）。points 依 COCO-17 順序，缺測為 null。 */
export interface PoseFrame {
  /** 相對第一幀的毫秒 */
  timestampMs: number
  points: Array<[number, number, number] | null>
}

/** 轉成 three 座標（公尺、y-up）後的一幀。 */
export interface PoseFrameVec {
  timestampMs: number
  points: Array<Vector3 | null>
}
