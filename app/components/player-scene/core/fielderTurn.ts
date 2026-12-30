/**
 * 守備員轉身看球（純函式，three 座標、弧度）。沒有守備員的資料，這是模擬。
 * 只由「擊球後幾秒」決定，所以拖時間軸、倒退都對得上。
 */

/** 反應時間與轉身時間（秒） */
const REACT_SEC = 0.22
const TURN_SEC = 0.55
/** 每個人晚一點點開始，不會像機器一樣同時轉 */
const STAGGER_SEC = 0.05

/** 模型正面朝 +Z；回傳讓人面向 (toX, toZ) 的 Y 軸角度 */
export function facingAngle(x: number, z: number, toX: number, toZ: number): number {
  return Math.atan2(toX - x, toZ - z)
}

/** @returns 目前的 Y 軸角度：先看本壘，擊球後轉向落點，走比較短的那一邊 */
export function fielderAngle(spot: { x: number, z: number }, landing: { x: number, z: number } | null, sinceContact: number, index: number): number {
  const home = facingAngle(spot.x, spot.z, 0, 0)
  if (!landing)
    return home
  const t = Math.min(Math.max((sinceContact - REACT_SEC - index * STAGGER_SEC) / TURN_SEC, 0), 1)
  const turn = facingAngle(spot.x, spot.z, landing.x, landing.z) - home
  return home + Math.atan2(Math.sin(turn), Math.cos(turn)) * t * t * (3 - 2 * t)
}
