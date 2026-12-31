import { describe, expect, it } from 'vitest'
import { DEFAULT_FOV, mapPreset, VIEW_PRESETS } from './cameraViews'

/** 地面上的點離畫面中心多遠（1 是邊緣），鏡頭近似正上方 */
function onScreen(view: ReturnType<typeof mapPreset>, x: number, z: number, aspect: number) {
  const half = view.position[1] * Math.tan(DEFAULT_FOV * Math.PI / 360)
  return Math.max(Math.abs(x) / (half * aspect), Math.abs(z - view.target[2]) / half)
}

describe('俯視的起始範圍', () => {
  it('落點在內野附近時，維持整個內野的範圍', () => {
    expect(mapPreset({ x: -16, z: -26 }, 1.4)).toEqual({ position: VIEW_PRESETS.top.position, target: VIEW_PRESETS.top.target })
    expect(mapPreset(null, 1.4).position).toEqual(VIEW_PRESETS.top.position)
  })

  it('落點在外野、本壘後方或兩側很遠時，落點與本壘、二壘都在畫面內', () => {
    for (const [x, z] of [[1, -100], [5, 59], [-90, -20]] as const) {
      const view = mapPreset({ x, z }, 1.4)
      expect(onScreen(view, x, z, 1.4)).toBeLessThan(1)
      expect(onScreen(view, 0, 0, 1.4)).toBeLessThan(1)
      expect(onScreen(view, 0, -39, 1.4)).toBeLessThan(1)
    }
  })
})
