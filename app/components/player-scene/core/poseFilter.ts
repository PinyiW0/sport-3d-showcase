/**
 * 離線平滑：對每個關節的每個座標做零相位二階 Butterworth 低通（正向一次、反向一次）。
 *
 * - 零相位：正反各濾一次，相位延遲互相抵銷，峰值位置不位移（即時濾波做不到，這裡是離線資料才可用）。
 * - 正反各一次等於把階數加倍：截止頻率處的增益是 -6 dB（單次是 -3 dB），這是 filtfilt 的通性。
 * - 預設 13.4 Hz：沿用前作對投球動作調出的截止頻率。
 * - 兩端用奇對稱延拓（以端點為中心鏡射）並以首值做初始狀態，抑制邊界暫態，常數訊號濾完不變。
 * - 先補缺值再濾波：濾波器需要連續的樣本，缺一點會讓整段傳播出去。補不起來的整條軌跡（全程缺測）維持原樣。
 */
import type { PoseFrame } from './types'
import { interpolateMissingPoints } from './poseRetarget'

export const DEFAULT_CUTOFF_HZ = 13.4

/** 延拓長度（樣本數）：三倍濾波器長度，同 scipy.signal.filtfilt 的預設 */
const PAD_LENGTH = 9

export interface FilterOptions {
  /** 取樣率（Hz） */
  sampleRateHz: number
  /** 截止頻率（Hz），預設 13.4 */
  cutoffHz?: number
  /** false 時只補缺值、不濾波 */
  enabled?: boolean
}

interface BiquadCoefficients {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/** 二階 Butterworth 低通（雙線性轉換，含頻率預扭曲） */
function butterworthLowpass(cutoffHz: number, sampleRateHz: number): BiquadCoefficients {
  const k = Math.tan(Math.PI * cutoffHz / sampleRateHz)
  const sqrt2k = Math.SQRT2 * k
  const norm = 1 / (1 + sqrt2k + k * k)
  const b0 = k * k * norm
  return { b0, b1: 2 * b0, b2: b0, a1: 2 * (k * k - 1) * norm, a2: (1 - sqrt2k + k * k) * norm }
}

/** 單向通過一次（direct form II transposed）；初始狀態設成「輸入恆為首值」的穩態，避免開頭暫態 */
function filterOnce(input: Float64Array, c: BiquadCoefficients): Float64Array {
  const out = new Float64Array(input.length)
  const x0 = input[0] ?? 0
  let z2 = (c.b2 - c.a2) * x0
  let z1 = (c.b1 - c.a1) * x0 + z2
  for (let i = 0; i < input.length; i++) {
    const x = input[i]!
    const y = c.b0 * x + z1
    z1 = c.b1 * x - c.a1 * y + z2
    z2 = c.b2 * x - c.a2 * y
    out[i] = y
  }
  return out
}

/** 零相位濾波一條訊號；長度不變。截止頻率超過奈奎斯特頻率或樣本太少時原樣回傳 */
export function filtfilt(signal: readonly number[], sampleRateHz: number, cutoffHz = DEFAULT_CUTOFF_HZ): number[] {
  const n = signal.length
  if (n < 3 || cutoffHz <= 0 || cutoffHz >= sampleRateHz / 2)
    return [...signal]
  const coefficients = butterworthLowpass(cutoffHz, sampleRateHz)

  const pad = Math.min(PAD_LENGTH, n - 1)
  const padded = new Float64Array(n + 2 * pad)
  for (let i = 0; i < pad; i++) {
    padded[i] = 2 * signal[0]! - signal[pad - i]!
    padded[pad + n + i] = 2 * signal[n - 1]! - signal[n - 2 - i]!
  }
  padded.set(signal, pad)

  const forward = filterOnce(padded, coefficients)
  const backward = filterOnce(forward.reverse(), coefficients).reverse()
  return Array.from(backward.subarray(pad, pad + n))
}

/** 由時間戳（毫秒）的中位數間隔估計取樣率；少於兩幀回 null */
export function estimateSampleRateHz(frames: readonly PoseFrame[]): number | null {
  if (frames.length < 2)
    return null
  const deltas: number[] = []
  for (let i = 1; i < frames.length; i++) {
    const dt = frames[i]!.timestampMs - frames[i - 1]!.timestampMs
    if (dt > 0)
      deltas.push(dt)
  }
  if (deltas.length === 0)
    return null
  deltas.sort((a, b) => a - b)
  return 1000 / deltas[Math.floor(deltas.length / 2)]!
}

/**
 * 補缺值後對所有關節座標做零相位低通。不修改輸入，回傳新陣列（長度、時間戳不變）。
 * 仍有缺測（整條軌跡都沒資料）的關節不濾波，維持 null。
 */
export function smoothPoseFrames(frames: readonly PoseFrame[], options: FilterOptions): PoseFrame[] {
  const filled = interpolateMissingPoints(frames)
  if (options.enabled === false || filled.length < 3)
    return filled

  const jointCount = filled[0]!.points.length
  for (let j = 0; j < jointCount; j++) {
    if (filled.some(frame => frame.points[j] == null))
      continue
    // 逐軸濾完再整組換成新座標，不就地改（補缺值產生的幀共用原資料的座標陣列）
    const axes = [0, 1, 2].map(axis => filtfilt(filled.map(frame => frame.points[j]![axis]!), options.sampleRateHz, options.cutoffHz))
    filled.forEach((frame, i) => {
      frame.points[j] = [axes[0]![i]!, axes[1]![i]!, axes[2]![i]!]
    })
  }
  return filled
}
