/** 擊球前後自動放慢（純函式，秒） */
export const SLOW_RATE = 0.1
const BEFORE_SEC = 0.2
const AFTER_SEC = 0.14
/** 進出慢動作的漸變長度，避免速度突然切換 */
const RAMP_SEC = 0.12

/** 目前該用的播放速率：擊球附近降到 SLOW_RATE，離開後回到 rate；rate 本來就更慢時不變 */
export function slowMotionRate(rate: number, timeSec: number, contactSec: number): number {
  if (rate <= SLOW_RATE)
    return rate
  const outside = Math.max(contactSec - BEFORE_SEC - timeSec, timeSec - contactSec - AFTER_SEC, 0)
  const t = Math.min(outside / RAMP_SEC, 1)
  return SLOW_RATE + (rate - SLOW_RATE) * t * t * (3 - 2 * t)
}
