import type { PoseFrame } from './types'
import { describe, expect, it } from 'vitest'
import { estimateSampleRateHz, filtfilt, smoothPoseFrames } from './poseFilter'

const FS = 125

describe('filtfilt 零相位低通', () => {
  it('常數訊號濾完不變', () => {
    const out = filtfilt(Array.from<number>({ length: 100 }).fill(3.7), FS)
    for (const v of out)
      expect(v).toBeCloseTo(3.7, 9)
  })

  it('長度不變', () => {
    for (const n of [0, 1, 2, 5, 40, 301])
      expect(filtfilt(Array.from({ length: n }, (_, i) => Math.sin(i)), FS)).toHaveLength(n)
  })

  it('高頻雜訊被衰減、低頻成分保留', () => {
    const n = 500
    const low = Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 2 * i / FS))
    const noisy = low.map((v, i) => v + 0.5 * Math.sin(2 * Math.PI * 50 * i / FS))
    const out = filtfilt(noisy, FS)
    // 避開兩端邊界，比較中段與純低頻訊號的最大誤差
    const maxError = Math.max(...out.slice(50, n - 50).map((v, i) => Math.abs(v - low[i + 50]!)))
    const noiseBefore = 0.5
    expect(maxError).toBeLessThan(noiseBefore * 0.05)
  })

  it('零相位：對稱脈衝濾波後峰值位置不位移', () => {
    const n = 101
    const pulse = Array.from({ length: n }, (_, i) => Math.exp(-((i - 50) ** 2) / 8))
    const out = filtfilt(pulse, FS)
    const peak = out.indexOf(Math.max(...out))
    expect(peak).toBe(50)
    // 左右對稱
    expect(out[45]).toBeCloseTo(out[55]!, 9)
  })

  it('截止頻率不低於奈奎斯特頻率時原樣回傳', () => {
    const signal = [1, 5, 2, 8, 3]
    expect(filtfilt(signal, FS, FS / 2)).toEqual(signal)
  })
})

describe('smoothPoseFrames', () => {
  function frames(): PoseFrame[] {
    return Array.from({ length: 60 }, (_, i) => ({
      timestampMs: i * 8,
      points: [[i % 2 === 0 ? 1 : -1, 100, 50], i === 30 ? null : [0, i, 0]] as PoseFrame['points'],
    }))
  }

  it('先補缺值再濾波，長度與時間戳不變，且不修改輸入', () => {
    const input = frames()
    const out = smoothPoseFrames(input, { sampleRateHz: FS })
    expect(out).toHaveLength(60)
    expect(out[30]!.points[1]).not.toBeNull()
    expect(out[10]!.timestampMs).toBe(80)
    expect(input[30]!.points[1]).toBeNull()
    expect(input[0]!.points[0]).toEqual([1, 100, 50])
  })

  it('每個座標的高頻抖動被壓低', () => {
    const out = smoothPoseFrames(frames(), { sampleRateHz: FS })
    expect(Math.abs(out[30]!.points[0]![0])).toBeLessThan(0.1)
  })

  it('enabled=false 只補缺值、不濾波', () => {
    const out = smoothPoseFrames(frames(), { sampleRateHz: FS, enabled: false })
    expect(out[0]!.points[0]).toEqual([1, 100, 50])
    expect(out[30]!.points[1]).toEqual([0, 30, 0])
  })

  it('整條軌跡都缺測的關節維持 null', () => {
    const input: PoseFrame[] = Array.from({ length: 10 }, (_, i) => ({ timestampMs: i * 8, points: [null] }))
    expect(smoothPoseFrames(input, { sampleRateHz: FS })[3]!.points[0]).toBeNull()
  })
})

describe('estimateSampleRateHz', () => {
  it('由時間戳中位數間隔估計取樣率', () => {
    const input: PoseFrame[] = [0, 8, 16, 24, 40].map(t => ({ timestampMs: t, points: [] }))
    expect(estimateSampleRateHz(input)).toBeCloseTo(125, 6)
    expect(estimateSampleRateHz(input.slice(0, 1))).toBeNull()
  })
})
