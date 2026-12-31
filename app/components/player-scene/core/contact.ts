/**
 * 擊球瞬間與球棒長度（純函式，three 座標、公尺）。
 * 資料的擊球時間常落在兩格之間，球棒頭的量測長度也會逐格跳動，直接拿來畫會看到球棒沒碰到球、球棒忽長忽短。
 */
import type { PoseFrameVec } from './types'
import { Line3, Vector3 } from 'three'

/**
 * 在 guess 前後各 reach 格內，找球棒離球最近的那一格；附近沒有球或球棒時回傳 guess。
 * 資料有給擊球點時，每一格都傳同一個點：擊球那一格常常沒量到球，拿附近幾格的球代替會偏幾十公分
 */
export function nearestContactFrame(
  bat: readonly PoseFrameVec[],
  ball: ReadonlyArray<Vector3 | null>,
  guess: number,
  reach = 3,
): number {
  let best = guess
  let bestDistance = Infinity
  for (let i = Math.max(guess - reach, 0); i <= Math.min(guess + reach, bat.length - 1); i++) {
    const [knob, head] = bat[i]!.points
    const at = ball[i]
    if (!knob || !head || !at)
      continue
    const distance = new Line3(knob, head).closestPointToPoint(at, true, new Vector3()).distanceTo(at)
    if (distance < bestDistance) {
      best = i
      bestDistance = distance
    }
  }
  return best
}

/** 整段球棒長度的中位數；沒有任何一格量到時回傳 null */
export function medianBatLength(bat: readonly PoseFrameVec[]): number | null {
  const lengths = bat
    .flatMap(({ points: [knob, head] }) => (knob && head ? [knob.distanceTo(head)] : []))
    .sort((a, b) => a - b)
  return lengths[Math.floor(lengths.length / 2)] ?? null
}
